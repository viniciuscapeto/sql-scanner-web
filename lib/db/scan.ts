import { getConnection, type AuthMode } from "./connection";
import {
  SLOW_QUERIES_SQL,
  MISSING_INDEXES_SQL,
  TABLE_SPACE_SQL,
  DB_SIZE_SQL,
  INTEGRITY_SQL,
  CONNECTIONS_SQL,
  UNUSED_INDEXES_SQL,
  LIST_DATABASES_UNORDERED_SQL,
} from "./queries";
import { saveScan } from "./history";
import { safeFloat, safeInt } from "../format";

export interface ScanParams {
  server: string;
  authMode?: AuthMode;
  user?: string;
  password?: string;
  databases?: string[];
  force?: boolean;
}

export interface ScanResult {
  slow_queries: Record<string, unknown>[];
  missing_indexes: Record<string, unknown>[];
  unused_indexes: Record<string, unknown>[];
  table_space: Record<string, Record<string, unknown>[]>;
  db_sizes: Record<string, unknown>[];
  connections: Record<string, unknown>[];
  integrity: Record<string, unknown>[];
  scanned_at: string;
  errors: string[];
  from_cache: boolean;
}

export class ScanInProgressError extends Error {}

function formatScannedAt(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(
    d.getMinutes()
  )}:${pad(d.getSeconds())}`;
}

// ── Cache/lock de scan ──────────────────────────────────────────────────────
// Processo Node único (self-hosted, não serverless) — mesmo comportamento do
// _scan_lock/_scan_cache do launcher.py: evita rodar duas varreduras em
// paralelo e reaproveita resultado recente para os mesmos parâmetros.
let scanInProgress = false;
const scanCache: { key: string | null; result: ScanResult | null; ts: number } = {
  key: null,
  result: null,
  ts: 0,
};
const SCAN_CACHE_TTL_MS = 20_000;

function scanCacheKey(server: string, authMode: AuthMode, user: string, databases: string[]): string {
  return JSON.stringify({ server, authMode, user, databases: [...databases].sort() });
}

export async function runScan(params: ScanParams): Promise<ScanResult> {
  const { server, authMode = "sql", user = "", password = "", force = false } = params;
  const selectedDbs = params.databases ?? [];

  const cacheKey = scanCacheKey(server, authMode, user, selectedDbs);
  const now = Date.now();
  if (!force && scanCache.key === cacheKey && now - scanCache.ts < SCAN_CACHE_TTL_MS && scanCache.result) {
    return { ...scanCache.result, from_cache: true };
  }

  if (scanInProgress) {
    throw new ScanInProgressError(
      "Já existe uma varredura em andamento nesta instância. Aguarde ela terminar antes de iniciar outra."
    );
  }
  scanInProgress = true;

  try {
    const result: ScanResult = {
      slow_queries: [],
      missing_indexes: [],
      unused_indexes: [],
      table_space: {},
      db_sizes: [],
      connections: [],
      integrity: [],
      scanned_at: formatScannedAt(new Date()),
      errors: [],
      from_cache: false,
    };

    const filterDb = (name: string) => !selectedDbs.length || selectedDbs.includes(name);

    try {
      const pool = await getConnection({ server, authMode, user, password });
      try {
        const slow = await pool.request().query(SLOW_QUERIES_SQL);
        for (const row of slow.recordset) {
          if (!filterDb(row.database_name)) continue;
          result.slow_queries.push({
            database_name: row.database_name,
            avg_elapsed_ms: safeFloat(row.avg_elapsed_ms),
            avg_cpu_ms: safeFloat(row.avg_cpu_ms),
            avg_logical_reads: safeFloat(row.avg_logical_reads),
            execution_count: safeInt(row.execution_count),
            total_elapsed_ms: safeFloat(row.total_elapsed_ms),
            last_execution_time: row.last_execution_time ? new Date(row.last_execution_time).toISOString() : null,
            query_text: (row.query_text ?? "").toString().trim(),
          });
        }

        const missing = await pool.request().query(MISSING_INDEXES_SQL);
        for (const row of missing.recordset) {
          if (!filterDb(row.database_name)) continue;
          result.missing_indexes.push({
            database_name: row.database_name,
            table_name: row.table_name,
            improvement_score: safeFloat(row.improvement_score),
            avg_impact_pct: safeFloat(row.avg_impact_pct),
            user_seeks: safeInt(row.user_seeks),
            user_scans: safeInt(row.user_scans),
            equality_columns: row.equality_columns ?? "",
            inequality_columns: row.inequality_columns ?? "",
            included_columns: row.included_columns ?? "",
            suggested_ddl: row.suggested_ddl ?? "",
          });
        }

        const dbSizes = await pool.request().query(DB_SIZE_SQL);
        for (const row of dbSizes.recordset) {
          if (!filterDb(row.database_name)) continue;
          result.db_sizes.push({
            database_name: row.database_name,
            total_size_mb: safeFloat(row.total_size_mb),
            data_size_mb: safeFloat(row.data_size_mb),
            log_size_mb: safeFloat(row.log_size_mb),
          });
        }

        const conns = await pool.request().query(CONNECTIONS_SQL);
        for (const row of conns.recordset) {
          if (!filterDb(row.database_name ?? "")) continue;
          result.connections.push({
            session_id: row.session_id,
            database_name: row.database_name ?? "",
            status: row.status ?? "",
            login_name: row.login_name ?? "",
            host_name: row.host_name ?? "",
            program_name: row.program_name ?? "",
            cpu_time: safeFloat(row.cpu_time),
            memory_kb: safeFloat(row.memory_kb),
            elapsed_sec: safeFloat(row.elapsed_sec),
            wait_type: row.wait_type ?? "",
            blocking_session_id: row.blocking_session_id ?? 0,
            current_query: (row.current_query ?? "").toString().trim(),
          });
        }

        const integrity = await pool.request().query(INTEGRITY_SQL);
        for (const row of integrity.recordset) {
          if (!filterDb(row.database_name)) continue;
          result.integrity.push({
            database_name: row.database_name,
            state_desc: row.state_desc ?? "",
            recovery_model: row.recovery_model_desc ?? "",
            suspect_pages: Number(row.suspect_pages ?? 0),
            page_verify: row.page_verify_option_desc ?? "",
            status: row.status ?? "OK",
          });
        }
      } finally {
        await pool.close();
      }
    } catch (e) {
      result.errors.push(`Erro nas DMVs globais: ${(e as Error).message}`);
    }

    let dbsToScan = selectedDbs;
    if (!dbsToScan.length) {
      try {
        const pool = await getConnection({ server, authMode, user, password });
        try {
          const r = await pool.request().query(LIST_DATABASES_UNORDERED_SQL);
          dbsToScan = r.recordset.map((row) => row.name as string);
        } finally {
          await pool.close();
        }
      } catch (e) {
        result.errors.push(`Erro ao listar bancos: ${(e as Error).message}`);
      }
    }

    for (const db of dbsToScan) {
      try {
        const pool = await getConnection({ server, authMode, user, password, database: db });
        try {
          const tableSpace = await pool.request().query(TABLE_SPACE_SQL);
          result.table_space[db] = tableSpace.recordset.map((row) => ({
            table_name: row.table_name,
            row_count: safeInt(row.row_count),
            total_mb: safeFloat(row.total_mb),
            used_mb: safeFloat(row.used_mb),
            data_mb: safeFloat(row.data_mb),
          }));

          const unused = await pool.request().query(UNUSED_INDEXES_SQL);
          for (const row of unused.recordset) {
            result.unused_indexes.push({
              database_name: db,
              table_name: row.table_name,
              index_name: row.index_name,
              type_desc: row.type_desc,
              user_seeks: safeInt(row.user_seeks),
              user_scans: safeInt(row.user_scans),
              user_lookups: safeInt(row.user_lookups),
              user_updates: safeInt(row.user_updates),
              index_size_mb: safeFloat(row.index_size_mb),
            });
          }
        } finally {
          await pool.close();
        }
      } catch (e) {
        result.errors.push(`Erro no banco '${db}': ${(e as Error).message}`);
      }
    }

    saveScan(result as unknown as Record<string, unknown>, server);
    scanCache.key = cacheKey;
    scanCache.result = result;
    scanCache.ts = Date.now();

    return result;
  } finally {
    scanInProgress = false;
  }
}

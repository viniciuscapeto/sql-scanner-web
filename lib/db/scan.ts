import { createHash } from "node:crypto";
import type sql from "mssql";
import { getConnection, type AuthMode } from "./connection";
import {
  slowQueriesSql,
  missingIndexesSql,
  TABLE_SPACE_SQL,
  DB_SIZE_SQL,
  INTEGRITY_SQL,
  CONNECTIONS_SQL,
  UNUSED_INDEXES_SQL,
  SERVER_INFO_SQL,
  DATABASE_STATES_SQL,
  BACKUPS_SQL,
} from "./queries";
import { saveScan } from "./history";
import { safeFloat, safeInt } from "../format";
import { RULES, backupIssues, backupTool, buildIndexDdl, integrityIssues } from "../rules";
import type { BackupInfo, ScanResult } from "../types";

export interface ScanParams {
  server: string;
  authMode?: AuthMode;
  user?: string;
  password?: string;
  databases?: string[];
  force?: boolean;
}

/** Quantos bancos analisar ao mesmo tempo na etapa por banco (cada um abre a sua conexão). */
const DB_CONCURRENCY = 6;

export class ScanInProgressError extends Error {}
export class ScanConnectionError extends Error {}

function formatScannedAt(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(
    d.getMinutes()
  )}:${pad(d.getSeconds())}`;
}

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);

/** Monta o BackupInfo das colunas com prefixo (f_, i_, l_) do BACKUPS_SQL; null se nunca houve. */
function backupFrom(row: Record<string, unknown>, p: string): BackupInfo | null {
  const finished = iso(row[`${p}_finished_at`]);
  if (!finished) return null;
  return {
    finished_at: finished,
    age_hours: safeFloat(row[`${p}_age_hours`]),
    size_mb: safeFloat(row[`${p}_size_mb`]),
    duration_sec: safeInt(row[`${p}_duration_sec`]),
    copy_only: row[`${p}_copy_only`] === 1,
    tool: backupTool(
      row[`${p}_device_type`] == null ? null : Number(row[`${p}_device_type`]),
      (row[`${p}_software`] as string | null) ?? null
    ),
    device: String(row[`${p}_device`] ?? ""),
  };
}

// Processo Node único (self-hosted, não serverless): o lock impede duas varreduras em
// paralelo nesta instância do app e o cache reaproveita o resultado recente.
let scanInProgress = false;
const scanCache: { key: string | null; result: ScanResult | null; ts: number } = { key: null, result: null, ts: 0 };

// A senha entra no hash: sem ela, uma senha errada devolvia o resultado em cache de quem
// acabou de varrer com a senha certa.
function scanCacheKey(p: Required<Omit<ScanParams, "force" | "databases">>, databases: string[]): string {
  const pwd = createHash("sha256").update(p.password).digest("hex");
  return JSON.stringify({ s: p.server, a: p.authMode, u: p.user, pwd, dbs: [...databases].sort() });
}

/** "AND <expr> IN (@db0, @db1)" + os parâmetros correspondentes. */
function dbInFilter(expr: string, dbs: string[]): string {
  if (!dbs.length) return "";
  return `AND ${expr} IN (${dbs.map((_, i) => `@db${i}`).join(", ")})`;
}

function withDbParams(req: sql.Request, dbs: string[]): sql.Request {
  dbs.forEach((db, i) => req.input(`db${i}`, db));
  return req;
}

export async function runScan(params: ScanParams): Promise<ScanResult> {
  const { server, authMode = "sql", user = "", password = "", force = false } = params;
  const selectedDbs = params.databases ?? [];
  const conn = { server, authMode, user, password };

  const cacheKey = scanCacheKey(conn, selectedDbs);
  if (
    !force &&
    scanCache.result &&
    scanCache.key === cacheKey &&
    Date.now() - scanCache.ts < RULES.scan.cacheTtlMs
  ) {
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
      backups: [],
      scanned_at: formatScannedAt(new Date()),
      errors: [],
      notices: [],
      server_info: null,
      server,
      from_cache: false,
    };
    const filterDb = (name: string | null) => !selectedDbs.length || (!!name && selectedDbs.includes(name));

    let pool: sql.ConnectionPool;
    try {
      pool = await getConnection(conn);
    } catch (e) {
      // Sem conexão não há o que salvar nem cachear.
      throw new ScanConnectionError(`Não foi possível conectar: ${(e as Error).message}`);
    }

    // Cada coleta falha sozinha: sem permissão em msdb, por exemplo, só a integridade some.
    // As coletas do servidor são independentes (cada uma grava no seu campo): `step` só
    // dispara a consulta e as várias rodam ao mesmo tempo no pool; o Promise.all abaixo espera todas.
    const steps: Promise<void>[] = [];
    function step(label: string, fn: () => Promise<void>) {
      steps.push(
        fn().catch((e) => {
          result.errors.push(`${label}: ${(e as Error).message}`);
        })
      );
    }

    let dbsToScan: string[] = [];
    try {
      step("Informações do servidor", async () => {
        const r = await pool.request().query(SERVER_INFO_SQL);
        const row = r.recordset[0];
        if (!row) return;
        result.server_info = {
          start_time: iso(row.start_time),
          uptime_days: row.uptime_days == null ? null : safeFloat(row.uptime_days),
          version: String(row.version ?? "").split("\n")[0].trim(),
          edition: row.edition ?? "",
          product_version: row.product_version ?? "",
        };
      });

      step("Queries lentas", async () => {
        const req = withDbParams(pool.request(), selectedDbs).input("top", RULES.scan.topSlowQueries);
        const r = await req.query(slowQueriesSql(dbInFilter("DB_NAME(pa.dbid)", selectedDbs)));
        for (const row of r.recordset) {
          const statement = (row.statement_text ?? "").toString().trim();
          const batch = (row.batch_text ?? "").toString().trim();
          result.slow_queries.push({
            database_name: row.database_name,
            avg_elapsed_ms: safeFloat(row.avg_elapsed_ms),
            avg_cpu_ms: safeFloat(row.avg_cpu_ms),
            avg_logical_reads: safeFloat(row.avg_logical_reads),
            execution_count: safeInt(row.execution_count),
            total_elapsed_ms: safeFloat(row.total_elapsed_ms),
            last_execution_time: iso(row.last_execution_time),
            query_text: statement || batch,
            batch_text: batch,
          });
        }
      });

      step("Índices ausentes", async () => {
        const req = withDbParams(pool.request(), selectedDbs).input("top", RULES.scan.topMissingIndexes);
        const r = await req.query(missingIndexesSql(dbInFilter("DB_NAME(mid.database_id)", selectedDbs)));
        for (const row of r.recordset) {
          const m = {
            table_name: row.table_name ?? "",
            statement: row.statement ?? "",
            equality_columns: row.equality_columns ?? "",
            inequality_columns: row.inequality_columns ?? "",
            included_columns: row.included_columns ?? "",
          };
          result.missing_indexes.push({
            database_name: row.database_name,
            table_name: m.table_name,
            improvement_score: safeFloat(row.improvement_score),
            avg_impact_pct: safeFloat(row.avg_impact_pct),
            user_seeks: safeInt(row.user_seeks),
            user_scans: safeInt(row.user_scans),
            last_user_seek: iso(row.last_user_seek),
            equality_columns: m.equality_columns,
            inequality_columns: m.inequality_columns,
            included_columns: m.included_columns,
            suggested_ddl: buildIndexDdl(m),
          });
        }
      });

      step("Tamanho dos bancos", async () => {
        const r = await pool.request().query(DB_SIZE_SQL);
        for (const row of r.recordset) {
          if (!filterDb(row.database_name)) continue;
          result.db_sizes.push({
            database_name: row.database_name,
            total_size_mb: safeFloat(row.total_size_mb),
            data_size_mb: safeFloat(row.data_size_mb),
            log_size_mb: safeFloat(row.log_size_mb),
          });
        }
      });

      step("Conexões", async () => {
        const r = await pool.request().query(CONNECTIONS_SQL);
        for (const row of r.recordset) {
          if (!filterDb(row.database_name)) continue;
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
      });

      step("Integridade", async () => {
        const r = await pool.request().query(INTEGRITY_SQL);
        for (const row of r.recordset) {
          if (!filterDb(row.database_name)) continue;
          const base = {
            state_desc: row.state_desc ?? "",
            suspect_pages: safeInt(row.suspect_pages),
            page_verify: row.page_verify_option_desc ?? "",
            checkdb_never: row.checkdb_never === 1,
            checkdb_age_days: row.checkdb_age_days == null ? null : safeInt(row.checkdb_age_days),
          };
          const issues = integrityIssues(base);
          result.integrity.push({
            database_name: row.database_name,
            recovery_model: row.recovery_model_desc ?? "",
            ...base,
            last_checkdb: base.checkdb_never ? null : iso(row.last_checkdb),
            issues: issues.map((i) => i.message),
            severity: issues[0]?.severity ?? "ok",
            status: issues[0]?.message ?? "OK",
          });
        }
      });

      step("Backups", async () => {
        const r = await pool.request().query(BACKUPS_SQL);
        for (const row of r.recordset) {
          if (!filterDb(row.database_name)) continue;
          const base = {
            database_name: row.database_name as string,
            state_desc: row.state_desc ?? "",
            recovery_model: row.recovery_model_desc ?? "",
            is_system: row.is_system === 1,
            full: backupFrom(row, "f"),
            diff: backupFrom(row, "i"),
            log: backupFrom(row, "l"),
          };
          const issues = backupIssues(base);
          result.backups!.push({
            ...base,
            issues: issues.map((i) => i.message),
            severity: issues[0]?.severity ?? "ok",
            status: issues[0]?.message ?? "OK",
          });
        }
      });

      step("Lista de bancos", async () => {
        const r = await pool.request().query(DATABASE_STATES_SQL);
        for (const row of r.recordset) {
          const name = row.name as string;
          if (!filterDb(name)) continue;
          if (row.state_desc !== "ONLINE") {
            result.notices!.push(`Banco '${name}' ignorado na análise por banco: estado ${row.state_desc}.`);
          } else if (row.has_access !== 1) {
            result.notices!.push(`Banco '${name}' ignorado na análise por banco: o login não tem acesso.`);
          } else {
            dbsToScan.push(name);
          }
        }
      });

      await Promise.all(steps);
    } finally {
      await pool.close();
    }

    if (!dbsToScan.length && selectedDbs.length && result.errors.some((e) => e.startsWith("Lista de bancos"))) {
      dbsToScan = selectedDbs;
    }

    // Análise por banco: vários bancos ao mesmo tempo (limite pra não pesar no servidor) e,
    // dentro de cada banco, as duas consultas em paralelo. O resultado é montado depois na
    // ordem original da lista, pra saída não depender de quem terminou primeiro.
    type DbOut = { tables?: ScanResult["table_space"][string]; unused?: ScanResult["unused_indexes"]; error?: string };
    const perDb: DbOut[] = new Array(dbsToScan.length);
    let next = 0;
    async function worker() {
      while (next < dbsToScan.length) {
        const idx = next++;
        const db = dbsToScan[idx];
        try {
          const dbPool = await getConnection({ ...conn, database: db });
          try {
            const [tableSpace, unused] = await Promise.all([
              dbPool.request().query(TABLE_SPACE_SQL),
              dbPool.request().input("top", RULES.scan.topUnusedIndexesPerDb).query(UNUSED_INDEXES_SQL),
            ]);
            perDb[idx] = {
              tables: tableSpace.recordset.map((row) => ({
                table_name: row.table_name,
                row_count: safeInt(row.row_count),
                total_mb: safeFloat(row.total_mb),
                used_mb: safeFloat(row.used_mb),
                data_mb: safeFloat(row.data_mb),
              })),
              unused: unused.recordset.map((row) => ({
                database_name: db,
                table_name: row.table_name,
                index_name: row.index_name,
                type_desc: row.type_desc,
                user_seeks: safeInt(row.user_seeks),
                user_scans: safeInt(row.user_scans),
                user_lookups: safeInt(row.user_lookups),
                user_updates: safeInt(row.user_updates),
                index_size_mb: safeFloat(row.index_size_mb),
              })),
            };
          } finally {
            await dbPool.close();
          }
        } catch (e) {
          perDb[idx] = { error: `Banco '${db}': ${(e as Error).message}` };
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(DB_CONCURRENCY, dbsToScan.length) }, worker));
    dbsToScan.forEach((db, i) => {
      const o = perDb[i];
      if (o.error) result.errors.push(o.error);
      if (o.tables) result.table_space[db] = o.tables;
      if (o.unused) result.unused_indexes.push(...o.unused);
    });

    saveScan(result, server);
    // Resultado com erro não vai pro cache: quem clicar de novo quer uma nova tentativa.
    if (!result.errors.length) {
      scanCache.key = cacheKey;
      scanCache.result = result;
      scanCache.ts = Date.now();
    }
    return result;
  } finally {
    scanInProgress = false;
  }
}

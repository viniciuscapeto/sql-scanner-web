// Fonte única das regras de negócio (limites, classificações e resumos). Módulo puro,
// sem dependência de Node ou de React: é importado tanto pelas rotas quanto pela UI, e
// docs/DOCUMENTACAO.md descreve exatamente estes valores — mude os dois juntos.

import type {
  ConnectionRow,
  IntegrityRow,
  LiveSession,
  MissingIndex,
  ScanResult,
  SlowQuery,
  UnusedIndex,
} from "./types";

export const RULES = {
  scan: {
    cacheTtlMs: 20_000,
    topSlowQueries: 30,
    topMissingIndexes: 30,
    topUnusedIndexesPerDb: 30,
  },
  slow: {
    /** Média por execução a partir da qual a query conta como "lenta". */
    warnMs: 1_000,
    criticalMs: 5_000,
  },
  missing: {
    mediumScore: 10_000,
    highScore: 100_000,
  },
  unused: {
    /** Abaixo disso as estatísticas de uso não servem de evidência. */
    minUptimeDays: 7,
    /** Abaixo disso a evidência existe, mas ainda pode faltar ciclo mensal. */
    reliableUptimeDays: 30,
    mediumUpdates: 1_000,
    highUpdates: 10_000,
    sizeWarnMb: 10,
    sizeCriticalMb: 100,
  },
  space: {
    bigDbMb: 10_240,
    /** Log maior que dados só alerta a partir deste tamanho de log (evita ruído em bancos minúsculos). */
    logHeavyMinMb: 1_024,
  },
  integrity: {
    checkdbMaxAgeDays: 7,
  },
  live: {
    pollMs: 4_000,
    slowWatchPollMs: 6_000,
  },
} as const;

export type Severity = "critical" | "warn" | "ok";

// ── Queries lentas ─────────────────────────────────────────────────────────

export function slowSeverity(avgMs: number): Severity {
  if (avgMs >= RULES.slow.criticalMs) return "critical";
  if (avgMs >= RULES.slow.warnMs) return "warn";
  return "ok";
}

export function isSlow(q: Pick<SlowQuery, "avg_elapsed_ms">): boolean {
  return q.avg_elapsed_ms >= RULES.slow.warnMs;
}

/** Texto usado para cruzar a query com o que está rodando agora (varreduras antigas não têm batch_text). */
export function slowMatchText(q: Pick<SlowQuery, "query_text" | "batch_text">): string {
  return q.batch_text || q.query_text;
}

// ── Índices ausentes ───────────────────────────────────────────────────────

export function missingSeverity(score: number): Severity {
  if (score > RULES.missing.highScore) return "critical";
  if (score > RULES.missing.mediumScore) return "warn";
  return "ok";
}

function stripBrackets(cols: string): string[] {
  return cols
    .split(",")
    .map((c) => c.trim().replace(/^\[|\]$/g, ""))
    .filter(Boolean);
}

/**
 * Monta o CREATE INDEX sugerido. Feito aqui e não no SQL porque a versão em T-SQL gerava
 * nome inválido (colchetes no meio do identificador) e "( , [col])" quando só havia
 * colunas de desigualdade.
 */
export function buildIndexDdl(m: {
  table_name: string;
  statement: string;
  equality_columns: string;
  inequality_columns: string;
  included_columns: string;
}): string {
  const eq = m.equality_columns.trim();
  const ineq = m.inequality_columns.trim();
  const keyCols = [eq, ineq].filter(Boolean).join(", ");
  if (!keyCols || !m.statement) return "";
  const tableShort = m.table_name.split(".").pop() ?? m.table_name;
  const nameParts = [tableShort, ...stripBrackets(eq), ...stripBrackets(ineq)].map((p) => p.replace(/[^\w]/g, ""));
  const name = `IX_${nameParts.join("_")}`.slice(0, 128);
  const include = m.included_columns.trim() ? ` INCLUDE (${m.included_columns.trim()})` : "";
  return `CREATE NONCLUSTERED INDEX [${name}] ON ${m.statement} (${keyCols})${include};`;
}

// ── Índices não usados ─────────────────────────────────────────────────────

export interface UnusedRecommendation {
  label: string;
  severity: Severity | "neutral";
  reason: string;
}

export function unusedRecommendation(
  r: Pick<UnusedIndex, "user_updates" | "index_size_mb">,
  uptimeDays: number | null
): UnusedRecommendation {
  const u = RULES.unused;
  if (uptimeDays !== null && uptimeDays < u.minUptimeDays) {
    return {
      label: "Aguardar",
      severity: "neutral",
      reason: `SQL Server ligado há menos de ${u.minUptimeDays} dias — ainda não há evidência de que o índice não é usado.`,
    };
  }
  if (r.user_updates > u.highUpdates || r.index_size_mb > u.sizeCriticalMb) {
    return {
      label: "Remover (alta)",
      severity: "critical",
      reason: "Nenhuma leitura e custo alto de escrita ou de espaço — maior ganho ao remover.",
    };
  }
  if (r.user_updates > u.mediumUpdates || r.index_size_mb > u.sizeWarnMb) {
    return {
      label: "Remover",
      severity: "warn",
      reason: "Nenhuma leitura e custo moderado de manutenção.",
    };
  }
  return {
    label: "Baixo impacto",
    severity: "ok",
    reason: "Nenhuma leitura, mas quase não custa nada mantê-lo; remover dá pouco ganho.",
  };
}

export function unusedSizeSeverity(mb: number): Severity {
  if (mb > RULES.unused.sizeCriticalMb) return "critical";
  if (mb > RULES.unused.sizeWarnMb) return "warn";
  return "ok";
}

// ── Sessões / bloqueios ────────────────────────────────────────────────────

/** Valores negativos (-2 DTC órfã, -3/-4) e auto-bloqueio por paralelismo não contam. */
export function isBlocked(s: Pick<ConnectionRow | LiveSession, "session_id" | "blocking_session_id">): boolean {
  return s.blocking_session_id > 0 && s.blocking_session_id !== s.session_id;
}

/**
 * Bloqueador-raiz: aparece como bloqueador de alguém e não está, ele mesmo, bloqueado.
 * É a sessão que precisa ser tratada para desfazer a cadeia inteira.
 */
export function headBlockers<T extends Pick<LiveSession, "session_id" | "blocking_session_id">>(sessions: T[]): number[] {
  const byId = new Map(sessions.map((s) => [s.session_id, s]));
  const blockers = new Set(sessions.filter(isBlocked).map((s) => s.blocking_session_id));
  return [...blockers].filter((id) => {
    const s = byId.get(id);
    return !s || !isBlocked(s);
  });
}

// ── Integridade ────────────────────────────────────────────────────────────

export interface IntegrityIssue {
  severity: "critical" | "warn";
  message: string;
}

/** Ordem = prioridade: o primeiro item vira o "Diagnóstico" da linha. */
export function integrityIssues(r: {
  state_desc: string;
  suspect_pages: number;
  page_verify: string;
  checkdb_never?: boolean;
  checkdb_age_days?: number | null;
}): IntegrityIssue[] {
  const out: IntegrityIssue[] = [];
  if (r.suspect_pages > 0) out.push({ severity: "critical", message: "Páginas suspeitas detectadas" });
  if (r.state_desc && r.state_desc !== "ONLINE") out.push({ severity: "critical", message: "Banco não está ONLINE" });
  if (r.page_verify !== "CHECKSUM") out.push({ severity: "warn", message: "PAGE_VERIFY não é CHECKSUM" });
  if (r.checkdb_never) {
    out.push({ severity: "warn", message: "DBCC CHECKDB nunca executado" });
  } else if (r.checkdb_age_days != null && r.checkdb_age_days > RULES.integrity.checkdbMaxAgeDays) {
    out.push({ severity: "warn", message: `Último CHECKDB há ${r.checkdb_age_days} dias` });
  }
  return out;
}

export function integritySeverity(r: Pick<IntegrityRow, "status" | "severity">): Severity {
  if (r.severity) return r.severity;
  return r.status === "OK" ? "ok" : "critical";
}

// ── Espaço ─────────────────────────────────────────────────────────────────

export function isLogHeavy(d: { data_size_mb: number; log_size_mb: number }): boolean {
  return d.log_size_mb > d.data_size_mb && d.log_size_mb >= RULES.space.logHeavyMinMb;
}

// ── Resumo (cards da visão geral, gráfico e comparação do histórico) ───────

export interface ScanSummaryMetrics {
  slow_over_threshold: number;
  slow_listed: number;
  slow_peak_avg_ms: number;
  missing_high: number;
  missing_listed: number;
  unused_listed: number;
  unused_mb: number;
  blocked_sessions: number;
  sessions: number;
  running_sessions: number;
  integrity_alerts: number;
  total_size_mb: number;
  dbs_scanned: number;
  errors: number;
}

export function summarizeScan(r: ScanResult): ScanSummaryMetrics {
  return {
    slow_over_threshold: r.slow_queries.filter(isSlow).length,
    slow_listed: r.slow_queries.length,
    slow_peak_avg_ms: r.slow_queries.reduce((m, q) => Math.max(m, q.avg_elapsed_ms), 0),
    missing_high: r.missing_indexes.filter((m) => m.improvement_score > RULES.missing.highScore).length,
    missing_listed: r.missing_indexes.length,
    unused_listed: r.unused_indexes.length,
    unused_mb: r.unused_indexes.reduce((s, u) => s + (u.index_size_mb || 0), 0),
    blocked_sessions: r.connections.filter(isBlocked).length,
    sessions: r.connections.length,
    running_sessions: r.connections.filter((c) => c.status === "running").length,
    integrity_alerts: r.integrity.filter((i) => i.status !== "OK").length,
    total_size_mb: r.db_sizes.reduce((s, d) => s + d.total_size_mb, 0),
    dbs_scanned: Object.keys(r.table_space ?? {}).length,
    errors: r.errors?.length ?? 0,
  };
}

export function topMissing(rows: MissingIndex[]): MissingIndex | undefined {
  return rows.reduce<MissingIndex | undefined>((best, r) => (!best || r.improvement_score > best.improvement_score ? r : best), undefined);
}

export function uptimeDays(r: Pick<ScanResult, "server_info">): number | null {
  return r.server_info?.uptime_days ?? null;
}

/** Datas do SQL Server chegam com o relógio do servidor marcado como UTC; exibe esse relógio. */
export function fmtServerDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "—";
  return d.toLocaleString("pt-BR", { timeZone: "UTC", dateStyle: "short", timeStyle: "short" });
}

export interface SlowQuery {
  database_name: string;
  avg_elapsed_ms: number;
  avg_cpu_ms: number;
  avg_logical_reads: number;
  execution_count: number;
  total_elapsed_ms: number;
  last_execution_time: string | null;
  /** Só o comando (statement) que gerou o custo. Em varreduras antigas é o lote inteiro. */
  query_text: string;
  /** Lote/procedure completo — usado para detectar a query rodando agora. */
  batch_text?: string;
}

export interface MissingIndex {
  database_name: string;
  table_name: string;
  improvement_score: number;
  avg_impact_pct: number;
  user_seeks: number;
  user_scans: number;
  equality_columns: string;
  inequality_columns: string;
  included_columns: string;
  suggested_ddl: string;
  last_user_seek?: string | null;
}

export interface UnusedIndex {
  database_name: string;
  table_name: string;
  index_name: string;
  type_desc: string;
  user_seeks: number;
  user_scans: number;
  user_lookups: number;
  user_updates: number;
  index_size_mb: number;
}

export interface TableSpaceRow {
  table_name: string;
  row_count: number;
  total_mb: number;
  used_mb: number;
  data_mb: number;
}

export interface DbSize {
  database_name: string;
  total_size_mb: number;
  data_size_mb: number;
  log_size_mb: number;
}

export interface ConnectionRow {
  session_id: number;
  database_name: string;
  status: string;
  login_name: string;
  host_name: string;
  program_name: string;
  cpu_time: number;
  memory_kb: number;
  elapsed_sec: number;
  wait_type: string;
  blocking_session_id: number;
  current_query: string;
}

export interface IntegrityRow {
  database_name: string;
  state_desc: string;
  recovery_model: string;
  suspect_pages: number;
  page_verify: string;
  /** Primeiro problema da lista (o mais grave) ou "OK". */
  status: string;
  issues?: string[];
  severity?: "critical" | "warn" | "ok";
  /** Relógio do servidor, serializado como se fosse UTC — exibir com timeZone "UTC". */
  last_checkdb?: string | null;
  checkdb_never?: boolean;
  checkdb_age_days?: number | null;
}

/** Último backup de cada tipo, lido do histórico do próprio servidor (msdb.dbo.backupset). */
export interface BackupInfo {
  /** Relógio do servidor, serializado como se fosse UTC — exibir com timeZone "UTC". */
  finished_at: string;
  /** Horas desde o fim do backup, pelo relógio do servidor. */
  age_hours: number;
  size_mb: number;
  duration_sec: number;
  copy_only: boolean;
  /** Ex.: "Backup Exec / VDI", "Disco", "Fita", "URL". */
  tool: string;
  /** Arquivo/dispositivo de destino (em VDI costuma ser um GUID). */
  device: string;
}

/** Um export Data Pump (expdp) do Oracle, lido do log anexado no e-mail diário. */
export interface OracleDump {
  /** Recebimento do e-mail, horário local do PC (ISO sem fuso). */
  received_at: string;
  age_hours: number;
  /** "Total estimation using BLOCKS method" do log, em GB. */
  size_gb: number | null;
  duration_sec: number | null;
  ok: boolean;
  /** Ex.: "successfully completed", "completed with 1 error(s)", "não terminou". */
  job_status: string;
  /** Erros ORA-/OSD- relevantes (sem os ignorados, como o ORA-39139). */
  errors: string[];
  dump_files: string[];
  file_name: string;
  /** Quantos logs menores do mesmo banco/dia foram descartados (servidores antigos). */
  discarded: number;
}

export interface OracleDumpRow {
  bank: string;
  last: OracleDump | null;
  history: OracleDump[];
  issues: string[];
  severity: "critical" | "warn" | "ok";
  status: string;
}

export interface BackupRow {
  database_name: string;
  state_desc: string;
  recovery_model: string;
  is_system: boolean;
  full: BackupInfo | null;
  diff: BackupInfo | null;
  log: BackupInfo | null;
  issues: string[];
  severity: "critical" | "warn" | "ok";
  /** Primeiro problema da lista (o mais grave) ou "OK". */
  status: string;
}

export interface ServerInfo {
  /** Relógio do servidor, serializado como se fosse UTC — exibir com timeZone "UTC". */
  start_time: string | null;
  uptime_days: number | null;
  version: string;
  edition: string;
  product_version: string;
}

export interface LiveSession {
  session_id: number;
  database_name: string;
  status: string;
  login_name: string;
  host_name: string;
  program_name: string;
  cpu_time: number;
  elapsed_sec: number;
  wait_type: string;
  wait_sec: number;
  blocking_session_id: number;
  current_query: string;
  blocker_query: string;
  /** Sessão bloqueadora não tem request ativo (ex.: transação aberta e ociosa). */
  blocker_idle?: boolean;
  blocker_login: string;
  blocker_host: string;
  blocker_database: string;
}

export interface ScanResult {
  slow_queries: SlowQuery[];
  missing_indexes: MissingIndex[];
  unused_indexes: UnusedIndex[];
  table_space: Record<string, TableSpaceRow[]>;
  db_sizes: DbSize[];
  connections: ConnectionRow[];
  integrity: IntegrityRow[];
  /** Ausente em varreduras gravadas antes da aba Backups. */
  backups?: BackupRow[];
  scanned_at: string;
  errors: string[];
  /** Avisos que não são falha (ex.: banco OFFLINE pulado). Ausente em varreduras antigas. */
  notices?: string[];
  server_info?: ServerInfo | null;
  server?: string;
  from_cache: boolean;
  in_progress?: boolean;
}

export interface ScanSummary {
  id: number;
  scanned_at: string;
  label: string;
  server: string;
  summary: import("./rules").ScanSummaryMetrics | null;
}

export type AuthMode = "sql" | "windows";

export interface ConnFormValues {
  server: string;
  authMode: AuthMode;
  user: string;
  password: string;
}

export type TabKey =
  | "overview"
  | "slow"
  | "missing"
  | "unused"
  | "space"
  | "conns"
  | "live"
  | "integrity"
  | "backups"
  | "history"
  | "chat";

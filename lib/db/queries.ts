// Consultas DMV. Regras de classificação ficam em lib/rules.ts; aqui só a coleta.

// Marca as consultas que o scanner roda dentro dos bancos de usuário, para que elas não
// apareçam no próprio ranking de queries lentas.
const SCANNER_MARK = "sql-scanner-web";
// `dbFilter` é um trecho "AND <expr> IN (@db0, @db1, ...)" montado em scan.ts com
// parâmetros — nunca concatenar nome de banco direto no SQL.

// A base de cada linha é o texto do lote no plan cache, mas dm_exec_sql_text.dbid é NULL
// para SQL ad-hoc — filtrar por ele descartava toda query que não fosse procedure. O banco
// de contexto vem do atributo 'dbid' do plano, que existe para qualquer tipo de lote.
export function slowQueriesSql(dbFilter: string): string {
  return `
SELECT TOP (@top)
    DB_NAME(pa.dbid)                                                  AS database_name,
    qs.total_elapsed_time  / NULLIF(qs.execution_count, 0) / 1000.0   AS avg_elapsed_ms,
    qs.total_worker_time   / NULLIF(qs.execution_count, 0) / 1000.0   AS avg_cpu_ms,
    qs.total_logical_reads / NULLIF(qs.execution_count, 0)            AS avg_logical_reads,
    qs.execution_count,
    qs.total_elapsed_time / 1000.0                                    AS total_elapsed_ms,
    qs.last_execution_time,
    SUBSTRING(qt.text, qs.statement_start_offset / 2 + 1,
        (CASE qs.statement_end_offset
             WHEN -1 THEN DATALENGTH(qt.text)
             ELSE qs.statement_end_offset
         END - qs.statement_start_offset) / 2 + 1)                    AS statement_text,
    qt.text                                                           AS batch_text
FROM sys.dm_exec_query_stats qs
CROSS APPLY sys.dm_exec_sql_text(qs.sql_handle) qt
CROSS APPLY (
    SELECT CONVERT(int, a.value) AS dbid
    FROM sys.dm_exec_plan_attributes(qs.plan_handle) a
    WHERE a.attribute = 'dbid'
) pa
WHERE pa.dbid > 4
  AND pa.dbid <> 32767
  AND qt.text NOT LIKE '%${SCANNER_MARK}%'
  ${dbFilter}
ORDER BY qs.total_elapsed_time DESC;
`;
}

// Score = custo médio × impacto % × (seeks + scans). Sem divisão por 100 no impacto: os
// cortes de lib/rules.ts (10.000 / 100.000) foram calibrados nessa escala.
export function missingIndexesSql(dbFilter: string): string {
  return `
SELECT TOP (@top)
    DB_NAME(mid.database_id)                                       AS database_name,
    OBJECT_SCHEMA_NAME(mid.object_id, mid.database_id) + '.'
        + OBJECT_NAME(mid.object_id, mid.database_id)              AS table_name,
    migs.avg_total_user_cost * migs.avg_user_impact
        * (migs.user_seeks + migs.user_scans)                      AS improvement_score,
    migs.avg_user_impact                                           AS avg_impact_pct,
    migs.user_seeks,
    migs.user_scans,
    migs.last_user_seek,
    mid.equality_columns,
    mid.inequality_columns,
    mid.included_columns,
    mid.statement
FROM sys.dm_db_missing_index_groups mig
JOIN sys.dm_db_missing_index_group_stats migs ON mig.index_group_handle = migs.group_handle
JOIN sys.dm_db_missing_index_details     mid  ON mig.index_handle       = mid.index_handle
WHERE mid.database_id > 4
  AND mid.database_id <> 32767
  ${dbFilter}
ORDER BY improvement_score DESC;
`;
}

// Roda no contexto de cada banco. total_mb/used_mb somam heap/clustered + todos os índices
// (in-row, LOB e row-overflow). Linhas vêm de uma agregação separada: juntar
// sys.partitions com sys.allocation_units repete cada partição por tipo de alocação e
// multiplicava a contagem de linhas de tabelas com colunas (max)/LOB.
export const TABLE_SPACE_SQL = `
-- ${SCANNER_MARK}
WITH pages AS (
    SELECT p.object_id,
           SUM(a.total_pages) AS total_pages,
           SUM(a.used_pages)  AS used_pages,
           SUM(CASE WHEN p.index_id < 2 THEN a.data_pages ELSE 0 END) AS data_pages
    FROM sys.partitions p
    JOIN sys.allocation_units a
      ON (a.type IN (1, 3) AND a.container_id = p.hobt_id)
      OR (a.type = 2       AND a.container_id = p.partition_id)
    GROUP BY p.object_id
),
row_counts AS (
    SELECT object_id, SUM(rows) AS row_count
    FROM sys.partitions
    WHERE index_id < 2
    GROUP BY object_id
)
SELECT
    s.name + '.' + t.name                  AS table_name,
    ISNULL(rc.row_count, 0)                AS row_count,
    pg.total_pages * 8 / 1024.0            AS total_mb,
    pg.used_pages  * 8 / 1024.0            AS used_mb,
    pg.data_pages  * 8 / 1024.0            AS data_mb
FROM sys.tables t
JOIN sys.schemas s        ON s.schema_id  = t.schema_id
JOIN pages pg             ON pg.object_id = t.object_id
LEFT JOIN row_counts rc   ON rc.object_id = t.object_id
WHERE t.is_ms_shipped = 0
ORDER BY total_mb DESC;
`;

export const DB_SIZE_SQL = `
SELECT
    DB_NAME(database_id)                                                             AS database_name,
    CAST(SUM(size) * 8 / 1024.0 AS DECIMAL(18,2))                                   AS total_size_mb,
    CAST(SUM(CASE WHEN type = 0 THEN size ELSE 0 END) * 8 / 1024.0 AS DECIMAL(18,2)) AS data_size_mb,
    CAST(SUM(CASE WHEN type = 1 THEN size ELSE 0 END) * 8 / 1024.0 AS DECIMAL(18,2)) AS log_size_mb
FROM sys.master_files
WHERE database_id > 4
GROUP BY database_id
ORDER BY total_size_mb DESC;
`;

// event_type 1/2/3 = erro 823/824, checksum inválido, torn page (4/5/7 já foram
// restaurados/reparados/desalocados). O diagnóstico é feito em lib/rules.ts.
// LastGoodCheckDbTime existe a partir do SQL Server 2016 SP2; em versões antigas vem NULL
// e o app trata como "desconhecido". 1900-01-01 = nunca executado.
export const INTEGRITY_SQL = `
SELECT
    d.name                                          AS database_name,
    d.state_desc,
    d.recovery_model_desc,
    ISNULL(sp.suspect_count, 0)                    AS suspect_pages,
    d.page_verify_option_desc,
    ck.last_checkdb,
    CASE WHEN YEAR(ck.last_checkdb) = 1900 THEN 1 ELSE 0 END           AS checkdb_never,
    CASE WHEN YEAR(ck.last_checkdb) > 1900
         THEN DATEDIFF(day, ck.last_checkdb, GETDATE()) END            AS checkdb_age_days
FROM sys.databases d
OUTER APPLY (
    SELECT CASE WHEN d.state_desc = 'ONLINE'
                THEN CONVERT(datetime, DATABASEPROPERTYEX(d.name, 'LastGoodCheckDbTime')) END AS last_checkdb
) ck
LEFT JOIN (
    SELECT database_id, COUNT(*) AS suspect_count
    FROM msdb.dbo.suspect_pages
    WHERE event_type IN (1,2,3)
    GROUP BY database_id
) sp ON sp.database_id = d.database_id
WHERE d.database_id > 4
ORDER BY suspect_pages DESC, d.name;
`;

/**
 * Sexta-feira sem depender de SET DATEFIRST/idioma: 05/01/1900 foi uma sexta.
 * O Backup Exec grava o incremental diário como type = 'D' no msdb, então só o 'D'
 * iniciado na sexta é o Full semanal; nos outros dias é o incremental.
 */
const IS_FRIDAY = `DATEDIFF(day, '19000105', b.backup_start_date) % 7 = 0`;

/** Último backup que atende à condição, com colunas prefixadas. */
function lastBackupApply(cond: string, p: string): string {
  return `
OUTER APPLY (
    SELECT TOP (1)
        b.backup_finish_date                                         AS ${p}_finished_at,
        DATEDIFF(minute, b.backup_finish_date, GETDATE()) / 60.0     AS ${p}_age_hours,
        b.backup_size / 1048576.0                                    AS ${p}_size_mb,
        DATEDIFF(second, b.backup_start_date, b.backup_finish_date)  AS ${p}_duration_sec,
        CAST(b.is_copy_only AS int)                                  AS ${p}_copy_only,
        mf.device_type                                               AS ${p}_device_type,
        mf.physical_device_name                                      AS ${p}_device,
        ms.software_name                                             AS ${p}_software
    FROM msdb.dbo.backupset b
    LEFT JOIN msdb.dbo.backupmediafamily mf
           ON mf.media_set_id = b.media_set_id AND mf.family_sequence_number = 1
    LEFT JOIN msdb.dbo.backupmediaset ms ON ms.media_set_id = b.media_set_id
    WHERE b.database_name = d.name AND (${cond})
    ORDER BY b.backup_finish_date DESC
) ${p}`;
}

/** Último Full (sexta) / Incremental / Log de cada banco (menos tempdb e snapshots). Inclui backups do Backup Exec (VDI). */
export const BACKUPS_SQL = `
SELECT
    d.name                                              AS database_name,
    d.state_desc,
    d.recovery_model_desc,
    CASE WHEN d.database_id <= 4 THEN 1 ELSE 0 END      AS is_system,
    f.*, i.*, l.*
FROM sys.databases d
${lastBackupApply(`b.type = 'D' AND ${IS_FRIDAY}`, "f")}
${lastBackupApply(`b.type = 'I' OR (b.type = 'D' AND NOT (${IS_FRIDAY}))`, "i")}
${lastBackupApply(`b.type = 'L'`, "l")}
WHERE d.database_id <> 2
  AND d.source_database_id IS NULL
ORDER BY d.name;
`;

export const CONNECTIONS_SQL = `
SELECT
    s.session_id,
    DB_NAME(s.database_id)                                 AS database_name,
    s.status,
    s.login_name,
    s.host_name,
    s.program_name,
    s.cpu_time,
    s.memory_usage * 8                                     AS memory_kb,
    s.total_elapsed_time / 1000                            AS elapsed_sec,
    r.wait_type,
    r.blocking_session_id,
    t.text                                                 AS current_query
FROM sys.dm_exec_sessions s
LEFT JOIN sys.dm_exec_requests r ON s.session_id = r.session_id
OUTER APPLY sys.dm_exec_sql_text(r.sql_handle) t
WHERE s.is_user_process = 1
  AND s.database_id NOT IN (1,2,3,4)
  AND s.session_id <> @@SPID
ORDER BY s.cpu_time DESC;
`;

// Um bloqueador comum é sessão "sleeping" com transação aberta: ela não tem linha em
// dm_exec_requests, então a query dele vem do último comando enviado pela conexão.
export const LIVE_MONITOR_SQL = `
SELECT
    s.session_id,
    DB_NAME(s.database_id)                                 AS database_name,
    s.status,
    s.login_name,
    s.host_name,
    s.program_name,
    s.cpu_time,
    s.total_elapsed_time / 1000                            AS elapsed_sec,
    r.wait_type,
    r.wait_time / 1000                                     AS wait_sec,
    r.blocking_session_id,
    t.text                                                 AS current_query,
    bt.text                                                AS blocker_query,
    CASE WHEN bs.session_id IS NOT NULL AND br.session_id IS NULL THEN 1 ELSE 0 END AS blocker_idle,
    bs.login_name                                          AS blocker_login,
    bs.host_name                                           AS blocker_host,
    DB_NAME(bs.database_id)                                AS blocker_database
FROM sys.dm_exec_sessions s
LEFT JOIN sys.dm_exec_requests  r  ON s.session_id    = r.session_id
OUTER APPLY sys.dm_exec_sql_text(r.sql_handle) t
LEFT JOIN sys.dm_exec_sessions  bs ON r.blocking_session_id = bs.session_id
LEFT JOIN sys.dm_exec_requests  br ON bs.session_id   = br.session_id
OUTER APPLY (
    SELECT TOP 1 c.most_recent_sql_handle
    FROM sys.dm_exec_connections c
    WHERE c.session_id = bs.session_id
) bc
OUTER APPLY sys.dm_exec_sql_text(COALESCE(br.sql_handle, bc.most_recent_sql_handle)) bt
WHERE s.is_user_process = 1
  AND s.database_id NOT IN (1,2,3,4)
  AND s.session_id <> @@SPID
ORDER BY r.blocking_session_id DESC, s.total_elapsed_time DESC;
`;

// Roda no contexto de cada banco. Clustered (index_id 1) e heap (0) ficam de fora: são a
// própria tabela, não um índice removível. PK/UNIQUE ficam de fora porque garantem regra.
export const UNUSED_INDEXES_SQL = `
-- ${SCANNER_MARK}
SELECT TOP (@top)
    OBJECT_SCHEMA_NAME(i.object_id) + '.' + OBJECT_NAME(i.object_id) AS table_name,
    i.name                                                 AS index_name,
    i.type_desc,
    ISNULL(ius.user_seeks,  0)                             AS user_seeks,
    ISNULL(ius.user_scans,  0)                             AS user_scans,
    ISNULL(ius.user_lookups,0)                             AS user_lookups,
    ISNULL(ius.user_updates,0)                             AS user_updates,
    ISNULL(ps.reserved_mb, 0)                              AS index_size_mb
FROM sys.indexes i
JOIN sys.objects o
      ON o.object_id = i.object_id AND o.type = 'U' AND o.is_ms_shipped = 0
LEFT JOIN sys.dm_db_index_usage_stats ius
      ON ius.object_id = i.object_id AND ius.index_id = i.index_id AND ius.database_id = DB_ID()
OUTER APPLY (
    SELECT SUM(p.reserved_page_count) * 8 / 1024.0 AS reserved_mb
    FROM sys.dm_db_partition_stats p
    WHERE p.object_id = i.object_id AND p.index_id = i.index_id
) ps
WHERE i.index_id > 1
  AND i.is_primary_key = 0
  AND i.is_unique = 0
  AND i.is_unique_constraint = 0
  AND i.is_disabled = 0
  AND i.is_hypothetical = 0
  AND ISNULL(ius.user_seeks,0) + ISNULL(ius.user_scans,0) + ISNULL(ius.user_lookups,0) = 0
ORDER BY ISNULL(ius.user_updates,0) DESC, index_size_mb DESC;
`;

export const SERVER_INFO_SQL = `
SELECT
    si.sqlserver_start_time                                        AS start_time,
    CAST(DATEDIFF(minute, si.sqlserver_start_time, GETDATE()) / 1440.0 AS DECIMAL(10,2)) AS uptime_days,
    CONVERT(nvarchar(128), SERVERPROPERTY('ProductVersion'))       AS product_version,
    CONVERT(nvarchar(128), SERVERPROPERTY('Edition'))              AS edition,
    @@VERSION                                                      AS version
FROM sys.dm_os_sys_info si;
`;

export const LIST_DATABASES_SQL =
  "SELECT name FROM sys.databases WHERE name NOT IN ('master','tempdb','model','msdb') ORDER BY name";

export const DATABASE_STATES_SQL = `
SELECT name, state_desc, HAS_DBACCESS(name) AS has_access
FROM sys.databases
WHERE name NOT IN ('master','tempdb','model','msdb')
ORDER BY name;
`;

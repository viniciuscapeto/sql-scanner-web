// Consultas DMV portadas verbatim de launcher.py (a versão "viva" do scanner Python).

export const SLOW_QUERIES_SQL = `
SELECT TOP 30
    DB_NAME(qt.dbid)                                        AS database_name,
    qs.total_elapsed_time / qs.execution_count / 1000.0    AS avg_elapsed_ms,
    qs.total_worker_time  / qs.execution_count / 1000.0    AS avg_cpu_ms,
    qs.total_logical_reads / qs.execution_count            AS avg_logical_reads,
    qs.execution_count,
    qs.total_elapsed_time / 1000.0                         AS total_elapsed_ms,
    qs.last_execution_time                                 AS last_execution_time,
    qt.text                                                AS query_text,
    qp.query_plan
FROM sys.dm_exec_query_stats qs
CROSS APPLY sys.dm_exec_sql_text(qs.sql_handle)   qt
CROSS APPLY sys.dm_exec_query_plan(qs.plan_handle) qp
WHERE qt.dbid IS NOT NULL
  AND DB_NAME(qt.dbid) NOT IN ('master','tempdb','model','msdb')
ORDER BY qs.total_elapsed_time DESC;
`;

export const MISSING_INDEXES_SQL = `
SELECT TOP 30
    DB_NAME(mid.database_id)                              AS database_name,
    OBJECT_NAME(mid.object_id, mid.database_id)          AS table_name,
    migs.avg_total_user_cost * migs.avg_user_impact
        * (migs.user_seeks + migs.user_scans)            AS improvement_score,
    migs.avg_user_impact                                 AS avg_impact_pct,
    migs.user_seeks,
    migs.user_scans,
    mid.equality_columns,
    mid.inequality_columns,
    mid.included_columns,
    'CREATE INDEX IX_' + OBJECT_NAME(mid.object_id, mid.database_id)
        + '_' + REPLACE(ISNULL(mid.equality_columns,'')
        + ISNULL('_' + mid.inequality_columns,''), ', ', '_')
        + ' ON ' + mid.statement
        + ' (' + ISNULL(mid.equality_columns,'')
        + ISNULL(', ' + mid.inequality_columns,'') + ')'
        + ISNULL(' INCLUDE (' + mid.included_columns + ')', '')  AS suggested_ddl
FROM sys.dm_db_missing_index_groups mig
JOIN sys.dm_db_missing_index_group_stats migs ON mig.index_group_handle = migs.group_handle
JOIN sys.dm_db_missing_index_details   mid   ON mig.index_handle        = mid.index_handle
WHERE mid.database_id NOT IN (1,2,3,4)
ORDER BY improvement_score DESC;
`;

// Antes este somava só a alocação do heap/índice clusterizado (i.index_id IN (0,1)) — ou
// seja, o tamanho "por tabela" ignorava por completo o espaço de todo índice não
// clusterizado. Numa tabela bem indexada isso subestima muito o tamanho real (era a causa
// do card "Top tabelas por banco" mostrar um total muito menor que o "Tamanho por banco",
// que vem do arquivo físico via sys.master_files e conta tudo). Agora total_mb/used_mb
// somam TODOS os índices da tabela — ainda não bate 100% com o arquivo físico (que também
// inclui o .ldf de log e espaço reservado/não alocado dentro do .mdf), mas fecha a maior
// parte da diferença. row_count e data_mb continuam vindo só do heap/clusterizado
// (índice_id < 2) pra não multiplicar a contagem de linhas por índice.
export const TABLE_SPACE_SQL = `
SELECT
    DB_NAME()                                              AS database_name,
    s.name + '.' + t.name                                 AS table_name,
    SUM(CASE WHEN i.index_id < 2 THEN p.rows ELSE 0 END)  AS row_count,
    SUM(a.total_pages)  * 8 / 1024.0                      AS total_mb,
    SUM(a.used_pages)   * 8 / 1024.0                      AS used_mb,
    SUM(CASE WHEN i.index_id < 2 THEN a.data_pages ELSE 0 END) * 8 / 1024.0 AS data_mb
FROM sys.tables t
JOIN sys.schemas        s  ON t.schema_id   = s.schema_id
JOIN sys.indexes        i  ON t.object_id   = i.object_id
JOIN sys.partitions     p  ON i.object_id   = p.object_id AND i.index_id = p.index_id
JOIN sys.allocation_units a ON p.partition_id = a.container_id
GROUP BY s.name, t.name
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

// Query mais confiável: usa sys.databases + msdb suspect_pages
export const INTEGRITY_SQL = `
SELECT
    d.name                                          AS database_name,
    d.state_desc,
    d.recovery_model_desc,
    ISNULL(sp.suspect_count, 0)                    AS suspect_pages,
    d.is_read_only,
    d.page_verify_option_desc,
    CASE
        WHEN d.page_verify_option_desc <> 'CHECKSUM' THEN 'PAGE_VERIFY não é CHECKSUM'
        WHEN ISNULL(sp.suspect_count, 0) > 0       THEN 'Páginas suspeitas detectadas'
        WHEN d.state_desc <> 'ONLINE'              THEN 'Banco não está ONLINE'
        ELSE 'OK'
    END                                            AS status
FROM sys.databases d
LEFT JOIN (
    SELECT database_id, COUNT(*) AS suspect_count
    FROM msdb.dbo.suspect_pages
    WHERE event_type IN (1,2,3)
    GROUP BY database_id
) sp ON sp.database_id = d.database_id
WHERE d.database_id > 4
ORDER BY suspect_pages DESC, d.name;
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
ORDER BY s.cpu_time DESC;
`;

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
    -- query do bloqueador
    bt.text                                                AS blocker_query,
    bs.login_name                                          AS blocker_login,
    bs.host_name                                           AS blocker_host,
    DB_NAME(bs.database_id)                                AS blocker_database
FROM sys.dm_exec_sessions s
LEFT JOIN sys.dm_exec_requests  r  ON s.session_id    = r.session_id
OUTER APPLY sys.dm_exec_sql_text(r.sql_handle) t
LEFT JOIN sys.dm_exec_sessions  bs ON r.blocking_session_id = bs.session_id
LEFT JOIN sys.dm_exec_requests  br ON bs.session_id   = br.session_id
OUTER APPLY sys.dm_exec_sql_text(br.sql_handle) bt
WHERE s.is_user_process = 1
  AND s.database_id NOT IN (1,2,3,4)
ORDER BY r.blocking_session_id DESC, s.total_elapsed_time DESC;
`;

export const UNUSED_INDEXES_SQL = `
SELECT TOP 30
    DB_NAME()                                              AS database_name,
    OBJECT_NAME(i.object_id)                              AS table_name,
    i.name                                                 AS index_name,
    i.type_desc,
    ISNULL(ius.user_seeks,  0)                            AS user_seeks,
    ISNULL(ius.user_scans,  0)                            AS user_scans,
    ISNULL(ius.user_lookups,0)                            AS user_lookups,
    ISNULL(ius.user_updates,0)                            AS user_updates,
    ps.reserved_page_count * 8 / 1024.0                  AS index_size_mb
FROM sys.indexes i
LEFT  JOIN sys.dm_db_index_usage_stats ius
      ON i.object_id = ius.object_id AND i.index_id = ius.index_id AND ius.database_id = DB_ID()
LEFT  JOIN sys.dm_db_partition_stats   ps
      ON i.object_id = ps.object_id  AND i.index_id = ps.index_id
WHERE i.type_desc <> 'HEAP'
  AND i.is_primary_key = 0
  AND i.is_unique = 0
  AND OBJECTPROPERTY(i.object_id, 'IsUserTable') = 1
  AND ISNULL(ius.user_seeks,0) + ISNULL(ius.user_scans,0) + ISNULL(ius.user_lookups,0) = 0
ORDER BY ISNULL(ius.user_updates,0) DESC;
`;

export const LIST_DATABASES_SQL =
  "SELECT name FROM sys.databases WHERE name NOT IN ('master','tempdb','model','msdb') ORDER BY name";

export const LIST_DATABASES_UNORDERED_SQL =
  "SELECT name FROM sys.databases WHERE name NOT IN ('master','tempdb','model','msdb')";

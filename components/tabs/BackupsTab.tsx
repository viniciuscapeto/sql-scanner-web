"use client";

import { useState, type ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Database, DatabaseBackup, History, Info, Loader2, Mail, XCircle } from "lucide-react";
import DataTable, { type Column } from "@/components/DataTable";
import Badge from "@/components/Badge";
import type { BackupInfo, BackupRow } from "@/lib/types";
import { RULES, fmtAge, fmtServerDate } from "@/lib/rules";
import { fmtDec } from "@/lib/format";
import OracleDumps, { type OracleSummary } from "./OracleDumps";

type Sev = BackupRow["severity"];
type Filter = Sev | "all";

const SEV_ORDER: Record<Sev, number> = { critical: 2, warn: 1, ok: 0 };
const SEV_TEXT: Record<Sev, string> = { critical: "text-critical", warn: "text-warn", ok: "text-ok" };
const SEV_DOT: Record<Sev, string> = { critical: "bg-critical", warn: "bg-warn", ok: "bg-ok" };

const usesLog = (r: BackupRow) => r.recovery_model === "FULL" || r.recovery_model === "BULK_LOGGED";

function fmtSize(mb: number): string {
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB`;
  return `${fmtDec(mb, 1)} MB`;
}

function fmtDuration(sec: number): string {
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  if (m < 60) return `${m}min ${sec % 60}s`;
  return `${Math.floor(m / 60)}h ${m % 60}min`;
}

function ageSeverity(b: BackupInfo | null, warnHours: number, critHours?: number): Sev {
  if (!b) return "critical";
  if (critHours != null && b.age_hours > critHours) return "critical";
  if (b.age_hours > warnHours) return "warn";
  return "ok";
}

/** Duas linhas: idade em destaque ("há 3 dias") e a data por baixo, discreta. */
function BackupCell({
  b,
  warnHours,
  critHours,
  emptyLabel = "nunca",
  emptySev = "critical",
}: {
  b: BackupInfo | null;
  warnHours: number;
  critHours?: number;
  emptyLabel?: string;
  emptySev?: Sev | "neutral";
}) {
  if (!b) {
    return (
      <span className={`inline-flex items-center gap-1.5 text-xs ${emptySev === "neutral" ? "text-muted" : SEV_TEXT[emptySev]}`}>
        {emptySev !== "neutral" && <span className={`h-2 w-2 shrink-0 rounded-full ${SEV_DOT[emptySev]}`} />}
        {emptyLabel}
      </span>
    );
  }
  const sev = ageSeverity(b, warnHours, critHours);
  return (
    <div
      className="leading-tight"
      title={`${b.tool}\nTamanho: ${fmtSize(b.size_mb)} · Duração: ${fmtDuration(b.duration_sec)}${
        b.device ? `\nDestino: ${b.device}` : ""
      }`}
    >
      <div className="flex items-center gap-1.5">
        <span className={`h-2 w-2 shrink-0 rounded-full ${SEV_DOT[sev]}`} />
        <span className={`text-xs font-semibold ${sev === "ok" ? "text-fg" : SEV_TEXT[sev]}`}>
          há {fmtAge(b.age_hours)}
        </span>
        {b.copy_only && (
          <Badge color="blue" small>
            copy-only
          </Badge>
        )}
      </div>
      <div className="mt-0.5 pl-3.5 font-mono text-[10px] text-muted">{fmtServerDate(b.finished_at)}</div>
    </div>
  );
}

function historySql(db: string): string {
  return `SELECT TOP 30
       CASE WHEN b.type = 'D' AND DATEDIFF(day, '19000105', b.backup_start_date) % 7 = 0 THEN 'Full'
            WHEN b.type IN ('D', 'I') THEN 'Incremental'
            WHEN b.type = 'L' THEN 'Log' ELSE b.type END AS tipo,
       b.backup_start_date, b.backup_finish_date,
       CAST(b.backup_size / 1048576.0 AS decimal(18,1)) AS tamanho_mb,
       b.is_copy_only, mf.device_type, mf.physical_device_name, b.user_name
FROM msdb.dbo.backupset b
LEFT JOIN msdb.dbo.backupmediafamily mf ON mf.media_set_id = b.media_set_id
WHERE b.database_name = N'${db.replace(/'/g, "''")}'
ORDER BY b.backup_finish_date DESC;`;
}

function StatTile({
  label,
  value,
  tone,
  active,
  onClick,
}: {
  label: string;
  value: number;
  tone: "accent" | Sev;
  active: boolean;
  onClick: () => void;
}) {
  const text = tone === "accent" ? "text-accent" : SEV_TEXT[tone];
  const border = tone === "accent" ? "border-l-accent" : tone === "ok" ? "border-l-ok" : tone === "warn" ? "border-l-warn" : "border-l-critical";
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      className={`flex flex-col gap-1 border border-l-4 p-3 text-left transition-colors ${border} ${
        active ? "border-accent/60 bg-panel" : "border-border bg-panel-2 hover:bg-panel"
      }`}
    >
      <span className="text-[11px] uppercase tracking-wide text-muted">{label}</span>
      <span className={`font-display text-2xl font-bold tabular-nums ${value === 0 && tone !== "accent" && tone !== "ok" ? "text-muted" : text}`}>
        {value}
      </span>
    </button>
  );
}

/** Cartão de resumo por tecnologia no topo da aba; clicar rola até a seção dela. */
function EngineCard({
  icon,
  title,
  subtitle,
  summary,
  onClick,
}: {
  icon: ReactNode;
  title: string;
  subtitle: string;
  summary: OracleSummary | null;
  onClick: () => void;
}) {
  const worst: Sev | null =
    !summary || "error" in summary ? null : summary.critical ? "critical" : summary.warn ? "warn" : "ok";
  const border = worst === "critical" ? "border-l-critical" : worst === "warn" ? "border-l-warn" : worst === "ok" ? "border-l-ok" : "border-l-border";
  return (
    <button
      onClick={onClick}
      className={`flex items-center gap-3 border border-l-4 border-border bg-panel-2 p-3 text-left transition-colors hover:bg-panel ${border}`}
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-accent/10 text-accent">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block font-display text-base font-bold uppercase tracking-wide">{title}</span>
        <span className="block text-[11px] text-muted">{subtitle}</span>
      </span>
      <span className="shrink-0 text-right text-xs">
        {!summary ? (
          <span className="inline-flex items-center gap-1 text-muted">
            <Loader2 size={12} className="animate-spin" /> lendo…
          </span>
        ) : "error" in summary ? (
          <span className="text-warn">indisponível</span>
        ) : (
          <>
            <span className="block font-semibold tabular-nums">{summary.total} banco(s)</span>
            <span className="block tabular-nums">
              <span className="text-ok">{summary.ok} ok</span>
              {summary.warn > 0 && <span className="text-warn"> · {summary.warn} alerta</span>}
              {summary.critical > 0 && <span className="text-critical"> · {summary.critical} crítico</span>}
            </span>
          </>
        )}
      </span>
    </button>
  );
}

export default function BackupsTab({
  rows,
  onShowQuery,
}: {
  rows: BackupRow[] | undefined;
  onShowQuery: (title: ReactNode, text: string) => void;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const [oracleSummary, setOracleSummary] = useState<OracleSummary | null>(null);

  if (!rows) {
    return (
      <div className="flex flex-col gap-6">
        <div className="py-6 text-center text-sm text-muted">
          Esta varredura foi gravada antes da aba Backups. Rode uma nova varredura para ver os backups do SQL Server.
        </div>
        <OracleDumps onShowQuery={onShowQuery} />
      </div>
    );
  }

  const b = RULES.backup;
  const count = (s: Sev) => rows.filter((r) => r.severity === s).length;
  const visible = filter === "all" ? rows : rows.filter((r) => r.severity === filter);
  const toggle = (f: Filter) => setFilter((cur) => (cur === f ? "all" : f));

  const columns: Column<BackupRow>[] = [
    {
      key: "database_name",
      header: "Banco",
      width: 220,
      sortValue: (r) => r.database_name,
      render: (r) => (
        <div className="leading-tight">
          <div className="truncate font-semibold text-fg">{r.database_name}</div>
          <div className="mt-0.5 text-[10px] uppercase tracking-wide text-muted">
            {r.recovery_model || "—"}
            {r.is_system && " · sistema"}
            {r.state_desc && r.state_desc !== "ONLINE" && ` · ${r.state_desc}`}
          </div>
        </div>
      ),
    },
    {
      key: "full",
      header: "Full",
      sortValue: (r) => r.full?.age_hours ?? Infinity,
      render: (r) => <BackupCell b={r.full} warnHours={b.fullWarnAgeHours} critHours={b.fullMaxAgeDays * 24} />,
    },
    {
      key: "diff",
      header: "Incremental",
      sortValue: (r) => r.diff?.age_hours ?? Infinity,
      render: (r) => <BackupCell b={r.diff} warnHours={b.dailyMaxAgeHours} emptyLabel="—" emptySev="neutral" />,
    },
    {
      key: "log",
      header: "Log",
      sortValue: (r) => (usesLog(r) ? (r.log?.age_hours ?? Infinity) : -1),
      render: (r) =>
        usesLog(r) ? (
          <BackupCell b={r.log} warnHours={b.logMaxAgeHours} emptySev="warn" />
        ) : (
          <span className="text-xs text-muted">não se aplica</span>
        ),
    },
    {
      key: "tool",
      header: "Ferramenta",
      width: 160,
      sortValue: (r) => r.full?.tool ?? "",
      render: (r) =>
        r.full ? (
          <div className="leading-tight" title={r.full.device}>
            <div className="truncate text-xs">{r.full.tool}</div>
            <div className="mt-0.5 font-mono text-[10px] text-muted">{fmtSize(r.full.size_mb)}</div>
          </div>
        ) : (
          <span className="text-xs text-muted">—</span>
        ),
    },
    {
      key: "status",
      header: "Situação",
      width: 250,
      sortValue: (r) => SEV_ORDER[r.severity] * 1e6 + (r.full?.age_hours ?? 1e5),
      render: (r) => {
        const Icon = r.severity === "ok" ? CheckCircle2 : r.severity === "warn" ? AlertTriangle : XCircle;
        return (
          <div className="leading-tight" title={r.issues.join("\n")}>
            <div className={`flex items-center gap-1.5 text-xs font-semibold ${SEV_TEXT[r.severity]}`}>
              <Icon size={13} className="shrink-0" />
              <span className="truncate">{r.severity === "ok" ? "Em dia" : r.status}</span>
            </div>
            {r.issues.length > 1 && (
              <div className="mt-0.5 pl-5 text-[10px] text-muted">+{r.issues.length - 1} outro(s) problema(s)</div>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <div>
        <div className="flex items-center gap-2 font-display text-lg font-bold uppercase tracking-wide">
          <DatabaseBackup size={18} className="text-accent" /> Backups
        </div>
        <p className="mt-0.5 text-[11px] text-muted">
          SQL Server (histórico do msdb, inclui os jobs do Backup Exec) e Oracle (dumps diários lidos do e-mail).
        </p>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <EngineCard
          icon={<Database size={18} />}
          title="SQL Server"
          subtitle="msdb · Backup Exec"
          summary={{ total: rows.length, ok: count("ok"), warn: count("warn"), critical: count("critical") }}
          onClick={() => document.getElementById("bk-sqlserver")?.scrollIntoView({ behavior: "smooth", block: "start" })}
        />
        <EngineCard
          icon={<Mail size={18} />}
          title="Oracle"
          subtitle="Data Pump · e-mail diário"
          summary={oracleSummary}
          onClick={() => document.getElementById("bk-oracle")?.scrollIntoView({ behavior: "smooth", block: "start" })}
        />
      </div>

      <div id="bk-sqlserver" className="flex scroll-mt-4 items-center gap-2 border-t border-border pt-4 font-display text-base font-bold uppercase tracking-wide">
        <Database size={16} className="text-accent" /> SQL Server{" "}
        <span className="font-normal normal-case text-muted">· backups pelo msdb</span>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatTile label="Bancos" value={rows.length} tone="accent" active={filter === "all"} onClick={() => setFilter("all")} />
        <StatTile label="Em dia" value={count("ok")} tone="ok" active={filter === "ok"} onClick={() => toggle("ok")} />
        <StatTile label="Alerta" value={count("warn")} tone="warn" active={filter === "warn"} onClick={() => toggle("warn")} />
        <StatTile
          label="Crítico"
          value={count("critical")}
          tone="critical"
          active={filter === "critical"}
          onClick={() => toggle("critical")}
        />
      </div>

      <div>
        <div className="mb-2 flex items-center justify-between text-[11px] text-muted">
          <span>
            {filter === "all" ? `${rows.length} banco(s)` : `${visible.length} de ${rows.length} banco(s)`}
            {filter !== "all" && (
              <button onClick={() => setFilter("all")} className="ml-2 text-accent hover:underline">
                mostrar todos
              </button>
            )}
          </span>
          <span className="inline-flex items-center gap-1">
            <History size={12} /> clique numa linha para ver o histórico de backups
          </span>
        </div>
        <DataTable
          columns={columns}
          rows={visible}
          rowKey={(r) => r.database_name}
          defaultSortKey="status"
          emptyMessage={
            rows.length ? "Nenhum banco nesta situação." : "Nenhum histórico de backup coletado (verifique a leitura no msdb)."
          }
          onRowClick={(r) =>
            onShowQuery(
              <>
                <History size={15} /> {r.database_name} — histórico de backups (rode no SSMS)
              </>,
              historySql(r.database_name)
            )
          }
          rowClassName={(r) => (r.severity === "critical" ? "bg-critical/[.06]" : r.severity === "warn" ? "bg-warn/[.06]" : "")}
        />
      </div>

      <div id="bk-oracle" className="scroll-mt-4 border-t border-border pt-4">
        <OracleDumps onShowQuery={onShowQuery} onSummary={setOracleSummary} />
      </div>

      <details className="group rounded-lg border border-border bg-panel-2 px-4 py-3 text-xs text-muted">
        <summary className="flex cursor-pointer select-none items-center gap-1.5 font-semibold text-fg">
          <Info size={13} className="text-accent" /> Como a situação é calculada
        </summary>
        <ul className="mt-2.5 flex list-disc flex-col gap-1.5 pl-5">
          <li>
            <span className="text-critical">Crítico</span>: banco que nunca teve Full, ou com o último Full há mais de{" "}
            {b.fullMaxAgeDays} dias.
          </li>
          <li>
            <span className="text-warn">Alerta</span>: Full semanal (sexta) passou de 7 dias; nenhum backup do dia —
            Full, Incremental ou Log — há mais de {b.dailyMaxAgeHours} h (só conta como Full o backup iniciado na sexta;
            nos outros dias é o incremental do Backup Exec); ou, em recovery FULL/BULK_LOGGED, sem backup de log há mais de{" "}
            {b.logMaxAgeHours} h (ou nunca).
          </li>
          <li>
            Recovery FULL sem backup de log faz o arquivo de log crescer até encher o disco: agende o backup de log ou mude
            o banco para <code>SIMPLE</code>.
          </li>
          <li>Passe o mouse numa data para ver ferramenta, tamanho, duração e destino do backup.</li>
        </ul>
      </details>
    </div>
  );
}

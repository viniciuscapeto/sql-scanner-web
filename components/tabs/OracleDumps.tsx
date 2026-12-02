"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, CheckCircle2, History, Loader2, Mail, RefreshCw, XCircle } from "lucide-react";
import DataTable, { type Column } from "@/components/DataTable";
import type { OracleDump, OracleDumpRow } from "@/lib/types";
import { RULES, fmtAge } from "@/lib/rules";

type Sev = OracleDumpRow["severity"];
const SEV_ORDER: Record<Sev, number> = { critical: 2, warn: 1, ok: 0 };
const SEV_TEXT: Record<Sev, string> = { critical: "text-critical", warn: "text-warn", ok: "text-ok" };
const SEV_DOT: Record<Sev, string> = { critical: "bg-critical", warn: "bg-warn", ok: "bg-ok" };

/** received_at vem no horário local do PC, sem fuso: exibir no fuso local. */
function fmtLocal(iso: string): string {
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? d.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "—";
}

function fmtGb(gb: number | null): string {
  if (gb == null) return "—";
  return gb >= 1 ? `${gb.toFixed(2).replace(".", ",")} GB` : `${Math.round(gb * 1024)} MB`;
}

function fmtDuration(sec: number | null): string {
  if (sec == null) return "—";
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  return m < 60 ? `${m}min ${sec % 60}s` : `${Math.floor(m / 60)}h ${m % 60}min`;
}

function ageSev(d: OracleDump): Sev {
  if (!d.ok) return "critical";
  return d.age_hours > RULES.backup.dailyMaxAgeHours ? "warn" : "ok";
}

function historyText(r: OracleDumpRow): string {
  const lines = r.history.map((d) => {
    const st = d.ok ? "OK  " : "ERRO";
    const extra = d.discarded ? `  (+${d.discarded} log menor descartado)` : "";
    const errs = d.errors.length ? `\n        ${d.errors.join("\n        ")}` : "";
    return `${fmtLocal(d.received_at)}  ${st}  ${fmtGb(d.size_gb).padStart(9)}  ${fmtDuration(d.duration_sec).padStart(10)}  ${d.job_status}${extra}${errs}`;
  });
  return [
    `-- ${r.bank}: export escolhido de cada dia (o de maior tamanho; os menores são de servidores antigos)`,
    `-- data            situação  tamanho    duração   fim do job`,
    ...lines,
    "",
    r.last?.dump_files.length ? `-- Arquivos do último dump:\n${r.last.dump_files.map((f) => `--   ${f}`).join("\n")}` : "",
  ].join("\n");
}

type DumpsResponse = { rows: OracleDumpRow[]; read_at: string };

async function requestDumps(force: boolean): Promise<DumpsResponse> {
  const res = await fetch(`/api/oracle-dumps${force ? "?refresh=1" : ""}`);
  const data = await res.json();
  if (!data.ok) throw new Error(data.error);
  return data;
}

/** Resumo para o cartão "Oracle" do topo da aba; `error` quando não deu pra ler o Outlook. */
export type OracleSummary = { total: number; ok: number; warn: number; critical: number } | { error: string };

export default function OracleDumps({
  onShowQuery,
  onSummary,
}: {
  onShowQuery: (title: ReactNode, text: string) => void;
  onSummary?: (s: OracleSummary) => void;
}) {
  const summaryRef = useRef(onSummary);
  useEffect(() => {
    summaryRef.current = onSummary;
  });
  const [rows, setRows] = useState<OracleDumpRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [readAt, setReadAt] = useState<string>("");

  // Estado só muda nos callbacks da resposta (nada síncrono dentro do efeito de carga inicial).
  const apply = useCallback((p: Promise<DumpsResponse>, alive: () => boolean = () => true) => {
    p.then(
      (data) => {
        if (!alive()) return;
        setRows(data.rows);
        setReadAt(data.read_at);
        setError(null);
        const n = (s: Sev) => data.rows.filter((r) => r.severity === s).length;
        summaryRef.current?.({ total: data.rows.length, ok: n("ok"), warn: n("warn"), critical: n("critical") });
      },
      (e: Error) => {
        if (!alive()) return;
        setError(e.message);
        summaryRef.current?.({ error: e.message });
      }
    ).finally(() => alive() && setLoading(false));
  }, []);

  useEffect(() => {
    let mounted = true;
    apply(requestDumps(false), () => mounted);
    return () => {
      mounted = false;
    };
  }, [apply]);

  const load = (force: boolean) => {
    setLoading(true);
    setError(null);
    apply(requestDumps(force));
  };

  const columns: Column<OracleDumpRow>[] = [
    {
      key: "bank",
      header: "Banco",
      width: 160,
      sortValue: (r) => r.bank,
      render: (r) => (
        <div className="leading-tight">
          <div className="truncate font-semibold text-fg">{r.bank}</div>
          <div className="mt-0.5 text-[10px] uppercase tracking-wide text-muted">Oracle · Data Pump</div>
        </div>
      ),
    },
    {
      key: "last",
      header: "Último export",
      width: 170,
      sortValue: (r) => r.last?.age_hours ?? Infinity,
      render: (r) => {
        if (!r.last) return <span className="text-xs text-critical">nenhum e-mail</span>;
        const sev = ageSev(r.last);
        return (
          <div className="leading-tight" title={r.last.file_name}>
            <div className="flex items-center gap-1.5">
              <span className={`h-2 w-2 shrink-0 rounded-full ${SEV_DOT[sev]}`} />
              <span className={`text-xs font-semibold ${sev === "ok" ? "text-fg" : SEV_TEXT[sev]}`}>há {fmtAge(r.last.age_hours)}</span>
            </div>
            <div className="mt-0.5 pl-3.5 font-mono text-[10px] text-muted">{fmtLocal(r.last.received_at)}</div>
          </div>
        );
      },
    },
    {
      key: "size",
      header: "Tamanho",
      width: 110,
      align: "right",
      sortValue: (r) => r.last?.size_gb ?? -1,
      render: (r) => <span className="font-mono text-xs">{fmtGb(r.last?.size_gb ?? null)}</span>,
    },
    {
      key: "duration",
      header: "Duração",
      width: 110,
      align: "right",
      sortValue: (r) => r.last?.duration_sec ?? -1,
      render: (r) => <span className="font-mono text-xs">{fmtDuration(r.last?.duration_sec ?? null)}</span>,
    },
    {
      key: "dump",
      header: "Arquivo do dump",
      width: 300,
      scrollableOnHover: true,
      sortValue: (r) => r.last?.dump_files[0] ?? "",
      render: (r) => (
        <span className="font-mono text-[11px] text-muted" title={r.last?.dump_files.join("\n")}>
          {r.last?.dump_files.join(", ") || "—"}
        </span>
      ),
    },
    {
      key: "status",
      header: "Situação",
      width: 260,
      sortValue: (r) => SEV_ORDER[r.severity] * 1e6 + (r.last?.age_hours ?? 1e5),
      render: (r) => {
        const Icon = r.severity === "ok" ? CheckCircle2 : r.severity === "warn" ? AlertTriangle : XCircle;
        return (
          <div className="leading-tight" title={r.issues.join("\n")}>
            <div className={`flex items-center gap-1.5 text-xs font-semibold ${SEV_TEXT[r.severity]}`}>
              <Icon size={13} className="shrink-0" />
              <span className="truncate">{r.severity === "ok" ? "Em dia" : r.status}</span>
            </div>
            {!!r.last?.discarded && (
              <div className="mt-0.5 pl-5 text-[10px] text-muted">
                +{r.last.discarded} log menor descartado (servidor antigo)
              </div>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 font-display text-base font-bold uppercase tracking-wide">
            <Mail size={16} className="text-accent" /> Oracle <span className="font-normal normal-case text-muted">· dumps diários (Data Pump)</span>
          </div>
          <p className="mt-0.5 text-[11px] text-muted">
            Lido dos e-mails da pasta “Arquivos de LOG diários” no Outlook clássico deste PC. A situação vem do log anexado
            (o e-mail diz OK mesmo quando falha); quando chegam 2 logs do mesmo banco, vale o de maior tamanho.
          </p>
        </div>
        <button
          onClick={() => load(true)}
          disabled={loading}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-border bg-panel-2 px-2.5 py-1.5 text-xs hover:bg-panel disabled:opacity-60"
        >
          {loading ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />} Atualizar
        </button>
      </div>

      {error ? (
        <div className="rounded-md border border-critical/40 bg-critical/[.06] px-3 py-2 text-xs text-critical">
          Não foi possível ler os e-mails: {error}
        </div>
      ) : !rows ? (
        <div className="flex items-center gap-2 px-1 py-4 text-xs text-muted">
          <Loader2 size={14} className="animate-spin" /> Lendo os e-mails do Outlook…
        </div>
      ) : (
        <>
          <DataTable
            columns={columns}
            rows={rows}
            rowKey={(r) => r.bank}
            defaultSortKey="status"
            emptyMessage="Nenhum e-mail de Datapump nos últimos 8 dias."
            onRowClick={(r) =>
              onShowQuery(
                <>
                  <History size={15} /> {r.bank} — histórico de exports
                </>,
                historyText(r)
              )
            }
            rowClassName={(r) => (r.severity === "critical" ? "bg-critical/[.06]" : r.severity === "warn" ? "bg-warn/[.06]" : "")}
          />
          {readAt && (
            <div className="text-right text-[10px] text-muted">
              lido às {new Date(readAt).toLocaleTimeString("pt-BR", { timeStyle: "short" })} · clique numa linha para ver o histórico
            </div>
          )}
        </>
      )}
    </div>
  );
}

"use client";

import type { ReactNode } from "react";
import { ArrowRight, CheckCircle2, AlertTriangle } from "lucide-react";
import OverviewGrid from "@/components/OverviewGrid";
import DataTable, { type Column } from "@/components/DataTable";
import Badge from "@/components/Badge";
import CodeSnip from "@/components/CodeSnip";
import type { ScanResult, SlowQuery, MissingIndex, TabKey } from "@/lib/types";
import { fmtDec } from "@/lib/format";

function Section({
  title,
  onSeeAll,
  children,
}: {
  title: string;
  onSeeAll?: () => void;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2.5">
      <div className="flex items-center justify-between">
        <h2 className="font-display text-lg font-bold uppercase tracking-wide text-fg">{title}</h2>
        {onSeeAll && (
          <button
            onClick={onSeeAll}
            className="flex items-center gap-1 text-xs font-medium text-accent hover:underline"
          >
            Ver tudo <ArrowRight size={13} />
          </button>
        )}
      </div>
      {children}
    </section>
  );
}

export default function OverviewTab({
  result,
  onNavigate,
  onShowQuery,
}: {
  result: ScanResult;
  onNavigate: (key: TabKey) => void;
  onShowQuery: (title: ReactNode, text: string) => void;
}) {
  const blocked = result.connections.filter((c) => c.blocking_session_id > 0);
  const integrityIssues = result.integrity.filter((r) => r.status !== "OK");

  const slowColumns: Column<SlowQuery>[] = [
    {
      key: "database_name",
      header: "Banco",
      sortValue: (r) => r.database_name,
      render: (r) => <Badge color="blue">{r.database_name}</Badge>,
    },
    {
      key: "query_text",
      header: "Query",
      sortValue: (r) => r.query_text,
      render: (r) => <CodeSnip text={r.query_text} onClick={() => onShowQuery(`${r.database_name} — query lenta`, r.query_text)} />,
    },
    {
      key: "avg_elapsed_ms",
      header: "Elapsed (ms)",
      align: "right",
      mono: true,
      sortValue: (r) => r.avg_elapsed_ms,
      render: (r) => fmtDec(r.avg_elapsed_ms),
    },
  ];

  const missingColumns: Column<MissingIndex>[] = [
    {
      key: "database_name",
      header: "Banco",
      sortValue: (r) => r.database_name,
      render: (r) => <Badge color="blue">{r.database_name}</Badge>,
    },
    { key: "table_name", header: "Tabela", sortValue: (r) => r.table_name || "", render: (r) => r.table_name || "-" },
    {
      key: "improvement_score",
      header: "Score",
      align: "right",
      mono: true,
      sortValue: (r) => r.improvement_score,
      render: (r) => fmtDec(r.improvement_score),
    },
  ];

  return (
    <div className="flex flex-col gap-8">
      <OverviewGrid result={result} onNavigate={onNavigate} />

      <Section title="Queries mais lentas" onSeeAll={() => onNavigate("slow")}>
        <DataTable
          columns={slowColumns}
          rows={result.slow_queries.slice(0, 5)}
          rowKey={(r, i) => `${r.database_name}-${i}`}
          emptyMessage="Nenhuma query lenta identificada."
        />
      </Section>

      <Section title="Maiores ganhos de índice ausente" onSeeAll={() => onNavigate("missing")}>
        <DataTable
          columns={missingColumns}
          rows={result.missing_indexes.slice(0, 5)}
          rowKey={(r, i) => `${r.database_name}-${r.table_name}-${i}`}
          emptyMessage="Nenhum índice ausente identificado."
        />
      </Section>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <Section title="Bloqueios ativos" onSeeAll={() => onNavigate("conns")}>
          {blocked.length === 0 ? (
            <p className="flex items-center gap-1.5 text-sm text-ok">
              <CheckCircle2 size={15} /> Nenhuma sessão travando outra agora.
            </p>
          ) : (
            <div className="flex flex-col gap-2">
              {blocked.slice(0, 5).map((c) => (
                <div key={c.session_id} className="rounded-[var(--radius-card)] border border-critical/25 bg-critical/[.07] p-3 text-[13px]">
                  <strong className="text-critical">Sessão {c.session_id}</strong> travada pela{" "}
                  <strong className="text-critical">{c.blocking_session_id}</strong> em {c.database_name}
                </div>
              ))}
            </div>
          )}
        </Section>

        <Section title="Integridade" onSeeAll={() => onNavigate("integrity")}>
          {integrityIssues.length === 0 ? (
            <p className="flex items-center gap-1.5 text-sm text-ok">
              <CheckCircle2 size={15} /> Nenhum problema de integridade detectado.
            </p>
          ) : (
            <div className="flex flex-col gap-2">
              {integrityIssues.slice(0, 5).map((r) => (
                <div key={r.database_name} className="flex items-center gap-1.5 rounded-[var(--radius-card)] border border-critical/25 bg-critical/[.07] p-3 text-[13px] text-critical">
                  <AlertTriangle size={14} /> <strong>{r.database_name}</strong> — {r.status}
                </div>
              ))}
            </div>
          )}
        </Section>
      </div>
    </div>
  );
}

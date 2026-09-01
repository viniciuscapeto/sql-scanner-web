"use client";

import type { ReactNode } from "react";
import { Search } from "lucide-react";
import DataTable, { type Column } from "@/components/DataTable";
import Badge from "@/components/Badge";
import CodeSnip from "@/components/CodeSnip";
import SlowWatchBanner from "@/components/SlowWatchBanner";
import type { SlowMatch } from "@/hooks/useSlowQueryWatch";
import type { SlowQuery } from "@/lib/types";

function severity(ms: number): "red" | "warn" | "ok" {
  if (ms > 5000) return "red";
  if (ms > 1000) return "warn";
  return "ok";
}

export default function SlowQueriesTab({
  rows,
  onShowQuery,
  slowMatches,
}: {
  rows: SlowQuery[];
  onShowQuery: (title: ReactNode, text: string) => void;
  slowMatches: SlowMatch[];
}) {
  const columns: Column<SlowQuery>[] = [
    { key: "database_name", header: "Banco", render: (r) => <Badge color="blue">{r.database_name}</Badge> },
    {
      key: "avg_elapsed_ms",
      header: "Avg Elapsed (ms)",
      align: "right",
      sortValue: (r) => r.avg_elapsed_ms,
      render: (r) => (
        <Badge color={severity(r.avg_elapsed_ms)}>{r.avg_elapsed_ms.toLocaleString("pt-BR")}</Badge>
      ),
    },
    {
      key: "avg_cpu_ms",
      header: "Avg CPU (ms)",
      align: "right",
      mono: true,
      sortValue: (r) => r.avg_cpu_ms,
      render: (r) => r.avg_cpu_ms.toLocaleString("pt-BR"),
    },
    {
      key: "avg_logical_reads",
      header: "Avg Reads",
      align: "right",
      mono: true,
      sortValue: (r) => r.avg_logical_reads,
      render: (r) => r.avg_logical_reads.toLocaleString("pt-BR"),
    },
    {
      key: "execution_count",
      header: "Execuções",
      align: "right",
      mono: true,
      sortValue: (r) => r.execution_count,
      render: (r) => r.execution_count.toLocaleString("pt-BR"),
    },
    {
      key: "total_elapsed_ms",
      header: "Tempo total (ms)",
      align: "right",
      mono: true,
      sortValue: (r) => r.total_elapsed_ms,
      render: (r) => r.total_elapsed_ms.toLocaleString("pt-BR"),
    },
    {
      key: "query_text",
      header: "Query",
      width: 380,
      render: (r) => (
        <CodeSnip
          text={r.query_text}
          onClick={(e) => {
            e.stopPropagation();
            onShowQuery(
              <>
                <Search size={15} /> {r.database_name} — query lenta
              </>,
              r.query_text
            );
          }}
        />
      ),
    },
  ];

  return (
    <div>
      <div className="mb-3.5 flex items-center gap-2">
        <span className="font-display text-lg font-bold uppercase tracking-wide">Queries com maior custo</span>
        <span className="text-[11px] font-normal text-muted">clique nas colunas para ordenar</span>
      </div>
      <SlowWatchBanner matches={slowMatches} />
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(r, i) => `${r.database_name}-${i}`}
        defaultSortKey="total_elapsed_ms"
        emptyMessage="Nenhuma query lenta identificada."
      />
    </div>
  );
}

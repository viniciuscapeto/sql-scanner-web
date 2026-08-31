"use client";

import type { ReactNode } from "react";
import { ClipboardList } from "lucide-react";
import DataTable, { type Column } from "@/components/DataTable";
import Badge from "@/components/Badge";
import type { MissingIndex } from "@/lib/types";

function severity(score: number): "red" | "warn" | "ok" {
  if (score > 100000) return "red";
  if (score > 10000) return "warn";
  return "ok";
}

export default function MissingIndexesTab({
  rows,
  onShowQuery,
}: {
  rows: MissingIndex[];
  onShowQuery: (title: ReactNode, text: string) => void;
}) {
  const columns: Column<MissingIndex>[] = [
    { key: "database_name", header: "Banco", render: (r) => <Badge color="blue">{r.database_name}</Badge> },
    { key: "table_name", header: "Tabela", render: (r) => r.table_name || "-" },
    {
      key: "improvement_score",
      header: "Score",
      align: "right",
      sortValue: (r) => r.improvement_score,
      render: (r) => <Badge color={severity(r.improvement_score)}>{r.improvement_score.toLocaleString("pt-BR")}</Badge>,
    },
    {
      key: "avg_impact_pct",
      header: "Impacto %",
      align: "right",
      mono: true,
      sortValue: (r) => r.avg_impact_pct,
      render: (r) => `${r.avg_impact_pct}%`,
    },
    {
      key: "user_seeks",
      header: "Seeks",
      align: "right",
      mono: true,
      sortValue: (r) => r.user_seeks,
      render: (r) => r.user_seeks.toLocaleString("pt-BR"),
    },
    {
      key: "user_scans",
      header: "Scans",
      align: "right",
      mono: true,
      sortValue: (r) => r.user_scans,
      render: (r) => r.user_scans.toLocaleString("pt-BR"),
    },
    {
      key: "equality_columns",
      header: "Colunas (eq)",
      render: (r) => <code className="font-mono text-[11px] text-muted">{r.equality_columns || "—"}</code>,
    },
    {
      key: "included_columns",
      header: "Include",
      render: (r) => <code className="font-mono text-[11px] text-muted">{r.included_columns || "—"}</code>,
    },
    {
      key: "ddl",
      header: "DDL sugerido",
      width: 140,
      render: (r) => (
        <button
          onClick={(e) => {
            e.stopPropagation();
            onShowQuery(
              <>
                <ClipboardList size={15} /> {r.database_name}.{r.table_name} — índice sugerido
              </>,
              r.suggested_ddl
            );
          }}
          className="rounded border border-border px-2 py-1 text-xs text-fg hover:bg-panel-2"
        >
          Ver DDL
        </button>
      ),
    },
  ];

  return (
    <div>
      <div className="mb-3.5 flex items-center gap-2 text-[15px] font-semibold">
        Índices ausentes{" "}
        <span className="text-[11px] font-normal text-muted">
          detectados pelo otimizador desde o último restart — clique nas colunas para ordenar, arraste a borda para redimensionar
        </span>
      </div>
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(r, i) => `${r.database_name}-${r.table_name}-${i}`}
        defaultSortKey="improvement_score"
        emptyMessage="Nenhum índice ausente identificado."
      />
    </div>
  );
}

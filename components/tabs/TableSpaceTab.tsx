"use client";

import { useState } from "react";
import { AlertCircle, Archive, Package, Trash2, AlertTriangle, ChevronDown, ChevronUp, Lightbulb } from "lucide-react";
import DataTable, { type Column } from "@/components/DataTable";
import SuggestionPanel, { type SuggestionItem } from "@/components/SuggestionPanel";
import type { DbSize, TableSpaceRow } from "@/lib/types";

function fmt(mb: number): string {
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
  return `${Math.round(mb)} MB`;
}

export default function TableSpaceTab({
  dbSizes,
  tableSpace,
}: {
  dbSizes: DbSize[];
  tableSpace: Record<string, TableSpaceRow[]>;
}) {
  const [openDb, setOpenDb] = useState<string | null>(Object.keys(tableSpace)[0] ?? null);

  const maxMb = Math.max(...dbSizes.map((r) => r.total_size_mb), 1);
  const logHeavy = dbSizes.filter((r) => (r.log_size_mb || 0) > (r.data_size_mb || 0));
  const bigDbs = dbSizes.filter((r) => r.total_size_mb >= 10240);

  const items: SuggestionItem[] = [
    {
      icon: AlertCircle,
      text: (
        <>
          <strong>
            Log maior que dados ({logHeavy.length} banco{logHeavy.length !== 1 ? "s" : ""}):
          </strong>{" "}
          {logHeavy.length > 0 ? (
            <>
              {logHeavy.map((r) => r.database_name).join(", ")} — indica que o log de transações não está sendo
              truncado regularmente. Verifique o Recovery Model: bancos em <strong>FULL</strong> precisam de backup de
              log periódico para truncar. Considere <strong>BACKUP LOG</strong> ou mudar para <strong>SIMPLE</strong>{" "}
              se não precisar de point-in-time recovery.
            </>
          ) : (
            "Nenhum banco com log maior que dados detectado."
          )}
        </>
      ),
    },
    {
      icon: Archive,
      text: (
        <>
          <strong>Shrink de log:</strong> após backup de log, execute <code>DBCC SHRINKFILE</code> para recuperar
          espaço do arquivo .ldf. Nunca faça shrink do arquivo de dados (.mdf) — causa fragmentação severa.
        </>
      ),
    },
    {
      icon: Package,
      text: (
        <>
          <strong>Compressão de dados:</strong> SQL Server suporta <strong>ROW</strong> e <strong>PAGE compression</strong>
          . Tabelas grandes com dados repetitivos podem ter 30–70% de redução. Use{" "}
          <code>sp_estimate_data_compression_savings</code> para avaliar antes de aplicar.
        </>
      ),
    },
    {
      icon: Trash2,
      text: (
        <>
          <strong>Índices não usados:</strong> veja a aba Índices Não Usados — cada índice ocupa espaço em disco e
          aumenta o tempo de escrita.
        </>
      ),
    },
  ];
  if (bigDbs.length > 0) {
    items.push({
      icon: AlertTriangle,
      text: (
        <>
          <strong>Bancos acima de 10 GB ({bigDbs.map((r) => `${r.database_name} ${fmt(r.total_size_mb)}`).join(", ")}
          ):</strong> considere particionamento de tabelas muito grandes, arquivamento de dados históricos ou
          filegroups separados para dados frios.
        </>
      ),
    });
  }

  const tableColumns: Column<TableSpaceRow>[] = [
    { key: "table_name", header: "Tabela", mono: true, render: (r) => r.table_name },
    {
      key: "row_count",
      header: "Linhas",
      align: "right",
      mono: true,
      sortValue: (r) => r.row_count,
      render: (r) => r.row_count.toLocaleString("pt-BR"),
    },
    {
      key: "total_mb",
      header: "Total (MB)",
      align: "right",
      mono: true,
      sortValue: (r) => r.total_mb,
      render: (r) => r.total_mb.toLocaleString("pt-BR"),
    },
    {
      key: "data_mb",
      header: "Dados (MB)",
      align: "right",
      mono: true,
      sortValue: (r) => r.data_mb,
      render: (r) => r.data_mb.toLocaleString("pt-BR"),
    },
  ];

  const dbs = Object.keys(tableSpace);

  return (
    <div className="flex flex-col gap-7">
      <SuggestionPanel
        title={
          <>
            <Lightbulb size={15} /> Sugestões para redução de espaço
          </>
        }
        items={items}
      />

      <div>
        <div className="mb-3 flex items-center gap-2 text-[15px] font-semibold">
          Tamanho por banco
          <span className="text-[11px] font-normal text-muted">
            <span style={{ color: "var(--color-accent)" }}>■</span> dados&nbsp;&nbsp;
            <span style={{ color: "var(--color-accent2)" }}>■</span> log
          </span>
        </div>
        <div className="flex flex-col gap-2">
          {dbSizes.map((r) => {
            const pct = ((r.total_size_mb / maxMb) * 100).toFixed(1);
            const dataPct = r.total_size_mb > 0 ? (((r.data_size_mb || 0) / r.total_size_mb) * 100).toFixed(1) : "100";
            const logPct = (100 - parseFloat(dataPct)).toFixed(1);
            return (
              <div
                key={r.database_name}
                title={`Dados: ${fmt(r.data_size_mb || 0)} | Log: ${fmt(r.log_size_mb || 0)}`}
                className="flex items-center gap-2.5"
              >
                <div className="w-40 truncate text-[13px]">{r.database_name}</div>
                <div className="h-2.5 flex-1 overflow-hidden rounded bg-border">
                  <div className="flex h-full overflow-hidden rounded" style={{ width: `${pct}%`, minWidth: 2 }}>
                    <div style={{ width: `${dataPct}%`, background: "var(--color-accent)" }} />
                    <div style={{ width: `${logPct}%`, background: "var(--color-accent2)", opacity: 0.8 }} />
                  </div>
                </div>
                <div className="w-20 shrink-0 text-right text-xs text-muted">{fmt(r.total_size_mb)}</div>
              </div>
            );
          })}
        </div>
      </div>

      <div>
        <div className="mb-3 flex items-center gap-2 text-[15px] font-semibold">
          Top tabelas por banco{" "}
          <span className="text-[11px] font-normal text-muted">clique no banco para expandir</span>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {dbs.length === 0 && <p className="text-sm text-muted">Nenhum banco varrido.</p>}
          {dbs.map((db) => {
            const totalMb = tableSpace[db].reduce((s, t) => s + (t.total_mb || 0), 0);
            return (
              <div key={db} className="overflow-hidden rounded-lg border border-border bg-panel-2">
                <button
                  onClick={() => setOpenDb(openDb === db ? null : db)}
                  className="flex w-full items-center justify-between px-3.5 py-2.5 text-left hover:bg-panel"
                >
                  <span className="flex items-center gap-1.5 text-[13px] font-semibold">
                    <Package size={14} /> {db}
                  </span>
                  <div className="flex items-center gap-2.5 text-[11px] text-muted">
                    <span>
                      {tableSpace[db].length} tabelas · {fmt(totalMb)}
                    </span>
                    {openDb === db ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                  </div>
                </button>
                {openDb === db && (
                  <div className="border-t border-border p-2">
                    <DataTable
                      columns={tableColumns}
                      rows={tableSpace[db]}
                      rowKey={(r) => r.table_name}
                      defaultSortKey="total_mb"
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

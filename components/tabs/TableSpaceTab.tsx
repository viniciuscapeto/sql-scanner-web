"use client";

import { useState } from "react";
import { AlertCircle, Archive, Package, Trash2, AlertTriangle, ChevronDown, Lightbulb } from "lucide-react";
import DataTable, { type Column } from "@/components/DataTable";
import SuggestionPanel, { type SuggestionItem } from "@/components/SuggestionPanel";
import type { DbSize, TableSpaceRow } from "@/lib/types";
import { fmtDec } from "@/lib/format";
import { RULES, isLogHeavy } from "@/lib/rules";

function fmt(mb: number): string {
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
  return `${Math.round(mb)} MB`;
}

export default function TableSpaceTab({
  dbSizes,
  tableSpace,
  recoveryModels,
}: {
  dbSizes: DbSize[];
  tableSpace: Record<string, TableSpaceRow[]>;
  recoveryModels: Record<string, string>;
}) {
  // Nenhum banco aberto por padrão — só expande quando a pessoa clica.
  const [openDb, setOpenDb] = useState<string | null>(null);

  const maxMb = Math.max(...dbSizes.map((r) => r.total_size_mb), 1);
  const logHeavy = dbSizes.filter(isLogHeavy);
  const logHeavyFull = logHeavy.filter((r) => recoveryModels[r.database_name] !== "SIMPLE");
  const logHeavySimple = logHeavy.filter((r) => recoveryModels[r.database_name] === "SIMPLE");
  const bigDbs = dbSizes.filter((r) => r.total_size_mb >= RULES.space.bigDbMb);
  const names = (list: DbSize[]) =>
    list.map((r) => `${r.database_name} (${recoveryModels[r.database_name] || "?"}, log ${fmt(r.log_size_mb)})`).join(", ");

  const items: SuggestionItem[] = [
    {
      icon: AlertCircle,
      tone: logHeavy.length > 0 ? "critical" : "info",
      text: (
        <>
          <strong>
            Log maior que dados ({logHeavy.length} banco{logHeavy.length !== 1 ? "s" : ""}):
          </strong>{" "}
          {logHeavy.length === 0 && (
            <>Nenhum banco com log maior que os dados e acima de {fmt(RULES.space.logHeavyMinMb)}.</>
          )}
          {logHeavyFull.length > 0 && (
            <>
              {names(logHeavyFull)} — em <strong>FULL</strong>/<strong>BULK_LOGGED</strong> o log só é liberado por{" "}
              <strong>BACKUP LOG</strong>. Confira se o job de backup de log está rodando; se não precisar de
              recuperação point-in-time, avalie mudar para <strong>SIMPLE</strong>.{" "}
            </>
          )}
          {logHeavySimple.length > 0 && (
            <>
              {names(logHeavySimple)} — em <strong>SIMPLE</strong> o log se libera sozinho no checkpoint; log grande
              aqui indica uma transação longa ou uma carga grande que já passou (confira{" "}
              <code>log_reuse_wait_desc</code> em <code>sys.databases</code>).
            </>
          )}
        </>
      ),
    },
    {
      icon: Archive,
      // "Nunca faça shrink do .mdf" — é a dica que evita estrago, não pode passar batido.
      tone: "warn",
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
      tone: "warn",
      text: (
        <>
          <strong>Bancos acima de {fmt(RULES.space.bigDbMb)} ({bigDbs.map((r) => `${r.database_name} ${fmt(r.total_size_mb)}`).join(", ")}
          ):</strong> considere particionamento de tabelas muito grandes, arquivamento de dados históricos ou
          filegroups separados para dados frios.
        </>
      ),
    });
  }

  const tableColumns: Column<TableSpaceRow>[] = [
    { key: "table_name", header: "Tabela", mono: true, sortValue: (r) => r.table_name, render: (r) => r.table_name },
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
      render: (r) => fmtDec(r.total_mb),
    },
    {
      key: "used_mb",
      header: "Usado (MB)",
      align: "right",
      mono: true,
      sortValue: (r) => r.used_mb,
      render: (r) => fmtDec(r.used_mb),
    },
    {
      key: "data_mb",
      header: "Dados (MB)",
      align: "right",
      mono: true,
      sortValue: (r) => r.data_mb,
      render: (r) => fmtDec(r.data_mb),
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
        <div className="mb-3 flex items-center gap-2">
          <span className="font-display text-lg font-bold uppercase tracking-wide">Tamanho por banco</span>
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
        <div className="mb-1 flex items-center gap-2">
          <span className="font-display text-lg font-bold uppercase tracking-wide">Top tabelas por banco</span>{" "}
          <span className="text-[11px] font-normal text-muted">clique no banco para expandir</span>
        </div>
        <p className="mb-3 text-[13px] text-muted">
          O total aqui soma tabelas + todos os índices — não é a mesma coisa que o tamanho do banco acima, que vem do
          arquivo físico (.mdf + .ldf) e inclui também o log de transações e espaço já reservado mas ainda não usado.
          Alguma diferença entre os dois é esperada; se estiver muito grande, sobra espaço livre pra recuperar com
          shrink do log (nunca do .mdf) ou compressão de dados — veja as sugestões acima.
        </p>
        {/* items-start: sem isso, o grid estica o card fechado até a altura do vizinho aberto
            na mesma linha — parecia um segundo dropdown abrindo "em branco" ao lado. */}
        <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-2">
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
                    <ChevronDown
                      size={14}
                      className={`transition-transform duration-200 ${openDb === db ? "rotate-180" : ""}`}
                    />
                  </div>
                </button>
                {/* Grid com uma linha de 0fr→1fr anima a altura sem JS medindo nada — e
                    funciona mesmo com o conteúdo só entrando no DOM quando abre: o React
                    já commitou a tabela antes do navegador pintar o próximo frame, então a
                    transição enxerga a altura real dos dois lados. Isso mantém cada
                    <DataTable> desmontada enquanto fechada — só a que está aberta existe no
                    DOM, senão a aba inteira renderiza a tabela de todo banco de uma vez. */}
                <div
                  className={`grid transition-[grid-template-rows] duration-200 ease-out ${
                    openDb === db ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
                  }`}
                >
                  <div className="overflow-hidden">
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
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

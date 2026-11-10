"use client";

import { useMemo, type ReactNode } from "react";
import { Search, CircleDot } from "lucide-react";
import DataTable, { type Column } from "@/components/DataTable";
import Badge, { severityColor } from "@/components/Badge";
import CodeSnip from "@/components/CodeSnip";
import SlowWatchBanner from "@/components/SlowWatchBanner";
import type { SlowMatch } from "@/hooks/useSlowQueryWatch";
import type { SlowQuery } from "@/lib/types";
import { normalizeSql, fmtDec } from "@/lib/format";
import { RULES, fmtServerDate, isSlow, slowMatchText, slowSeverity } from "@/lib/rules";

function fmtDuration(sec: number): string {
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m ${s}s`;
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
  // slowMatches vem do polling de fundo (useSlowQueryWatch, a cada 6s) — cruza
  // com as linhas da tabela por texto normalizado da query para saber, sem
  // precisar trocar de aba, quais dessas queries estão rodando agora e há
  // quanto tempo. Reflete automaticamente a cada novo ciclo do polling.
  const runningByQuery = useMemo(() => {
    const map = new Map<string, SlowMatch>();
    for (const m of slowMatches) {
      const k = normalizeSql(m.query_text);
      const prev = map.get(k);
      if (!prev || m.elapsed_sec > prev.elapsed_sec) map.set(k, m);
    }
    return map;
  }, [slowMatches]);
  const runningFor = (r: SlowQuery) => runningByQuery.get(normalizeSql(slowMatchText(r)));
  const overThreshold = rows.filter(isSlow).length;

  const columns: Column<SlowQuery>[] = [
    {
      key: "running",
      header: "Agora",
      width: 130,
      sortValue: (r) => runningFor(r)?.elapsed_sec ?? -1,
      render: (r) => {
        const match = runningFor(r);
        if (!match) return <span className="text-muted">-</span>;
        return (
          <span
            className="inline-flex items-center gap-1 text-critical"
            title={`SPID ${match.session_id} · ${match.database_name} · rodando há ${fmtDuration(match.elapsed_sec)} (atualiza a cada 6s)`}
          >
            <CircleDot size={11} className="animate-pulse" />
            rodando há {fmtDuration(match.elapsed_sec)}
          </span>
        );
      },
    },
    {
      key: "database_name",
      header: "Banco",
      sortValue: (r) => r.database_name,
      render: (r) => <Badge color="blue">{r.database_name}</Badge>,
    },
    {
      key: "avg_elapsed_ms",
      header: "Média (ms)",
      align: "right",
      sortValue: (r) => r.avg_elapsed_ms,
      render: (r) => (
        <Badge color={severityColor(slowSeverity(r.avg_elapsed_ms))}>{fmtDec(r.avg_elapsed_ms)}</Badge>
      ),
    },
    {
      key: "avg_cpu_ms",
      header: "Avg CPU (ms)",
      align: "right",
      mono: true,
      sortValue: (r) => r.avg_cpu_ms,
      render: (r) => fmtDec(r.avg_cpu_ms),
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
      render: (r) => fmtDec(r.total_elapsed_ms),
    },
    {
      key: "last_execution_time",
      header: "Última execução",
      mono: true,
      sortValue: (r) => r.last_execution_time ?? "",
      render: (r) => fmtServerDate(r.last_execution_time),
    },
    {
      key: "query_text",
      header: "Query",
      width: 380,
      sortValue: (r) => r.query_text,
      render: (r) => (
        <CodeSnip
          text={r.query_text}
          onClick={(e) => {
            e.stopPropagation();
            onShowQuery(
              <>
                <Search size={15} /> {r.database_name} — query lenta
              </>,
              r.batch_text && r.batch_text !== r.query_text
                ? `${r.query_text}\n\n-- lote/procedure completo --\n${r.batch_text}`
                : r.query_text
            );
          }}
        />
      ),
    },
  ];

  return (
    <div>
      <div className="mb-1 flex flex-wrap items-center gap-2">
        <span className="font-display text-lg font-bold uppercase tracking-wide">Queries com maior custo</span>
        <span className="text-[11px] font-normal text-muted">clique nas colunas para ordenar</span>
      </div>
      <p className="mb-3.5 text-[12px] text-muted">
        As {RULES.scan.topSlowQueries} queries que mais consumiram tempo no total desde que entraram no cache de
        planos. {overThreshold} delas têm média ≥ {RULES.slow.warnMs.toLocaleString("pt-BR")} ms por execução (lentas);
        as demais estão aqui pelo volume de execuções.
      </p>
      <SlowWatchBanner matches={slowMatches} />
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(r, i) => `${r.database_name}-${i}`}
        defaultSortKey="total_elapsed_ms"
        // Rodando agora sobe pro topo, e entre as rodando a que está há mais tempo
        // rodando fica na frente — independe de qual coluna a pessoa escolher pra
        // ordenar o restante da tabela.
        pin={(r) => runningFor(r)?.elapsed_sec ?? null}
        emptyMessage="Nenhuma query lenta identificada."
      />
    </div>
  );
}

"use client";

import type { ReactNode } from "react";
import {
  ClipboardList,
  Lightbulb,
  Zap,
  AlertTriangle,
  XCircle,
  Layers,
  PenLine,
  Clock,
  ShieldCheck,
} from "lucide-react";
import DataTable, { type Column } from "@/components/DataTable";
import Badge, { severityColor } from "@/components/Badge";
import SuggestionPanel, { type SuggestionItem } from "@/components/SuggestionPanel";
import type { MissingIndex } from "@/lib/types";
import { fmtDec } from "@/lib/format";
import { RULES, missingSeverity } from "@/lib/rules";

const HIGH = RULES.missing.highScore;
const MEDIUM = RULES.missing.mediumScore;
const n = (v: number) => v.toLocaleString("pt-BR");

export default function MissingIndexesTab({
  rows,
  onShowQuery,
}: {
  rows: MissingIndex[];
  onShowQuery: (title: ReactNode, text: string) => void;
}) {
  const highGain = rows.filter((r) => missingSeverity(r.improvement_score) === "critical");
  const mediumGain = rows.filter((r) => missingSeverity(r.improvement_score) === "warn");
  const lowGain = rows.filter((r) => missingSeverity(r.improvement_score) === "ok");
  const topScore = rows.reduce((m, r) => Math.max(m, r.improvement_score), 0);

  // Tabelas com mais de uma sugestão: candidatas a virar um índice só, não vários.
  const tablesWithOverlap = new Set(
    Object.entries(
      rows.reduce<Record<string, number>>((acc, r) => {
        const key = `${r.database_name}.${r.table_name}`;
        acc[key] = (acc[key] ?? 0) + 1;
        return acc;
      }, {})
    )
      .filter(([, count]) => count > 1)
      .map(([key]) => key)
  );

  const items: SuggestionItem[] = [];
  if (highGain.length > 0) {
    items.push({
      icon: Zap,
      tone: "critical",
      text: (
        <>
          <strong>Criar primeiro ({highGain.length}):</strong> score acima de {n(HIGH)}. O score é{" "}
          <code>custo médio da query × impacto % × (seeks + scans)</code>, ou seja, já pondera o quanto dói, o quanto
          melhora e com que frequência acontece. Esses são os que devolvem mais leitura evitada por índice criado —
          espere queda em <strong>logical reads</strong> e CPU nas queries que batem nessas tabelas.
        </>
      ),
    });
  }
  if (mediumGain.length > 0) {
    items.push({
      icon: AlertTriangle,
      tone: "warn",
      text: (
        <>
          <strong>Avaliar ({mediumGain.length}):</strong> score entre {n(MEDIUM)} e {n(HIGH)} — ganho real, mas
          compare com o custo de escrita. Se a tabela recebe muito INSERT/UPDATE, o índice novo desacelera toda
          gravação; confira o volume de escrita da tabela (<code>sys.dm_db_index_usage_stats.user_updates</code> do
          índice clusterizado) antes de decidir.
        </>
      ),
    });
  }
  if (lowGain.length > 0) {
    items.push({
      icon: XCircle,
      text: (
        <>
          <strong>Baixa prioridade ({lowGain.length}):</strong> score até {n(MEDIUM)} — normalmente o custo de manutenção
          supera o ganho. Deixe para depois de resolver os de cima e só revisite se a query correspondente virar
          problema real.
        </>
      ),
    });
  }
  if (tablesWithOverlap.size > 0) {
    items.push({
      icon: Layers,
      tone: "warn",
      text: (
        <>
          <strong>Consolide antes de criar ({tablesWithOverlap.size} tabela(s) com sugestões repetidas):</strong> as
          DMVs sugerem um índice por padrão de query, então a mesma tabela aparece várias vezes com colunas parecidas.
          Junte num índice só: colunas de igualdade primeiro (a mais seletiva na frente), depois as de desigualdade, e
          o resto como <code>INCLUDE</code>. Criar as sugestões uma a uma gera índices redundantes.
        </>
      ),
    });
  }
  items.push({
    icon: PenLine,
    tone: "warn",
    text: (
      <>
        <strong>O DDL sugerido é rascunho, não receita:</strong> ele junta as colunas que o otimizador pediu
        (igualdade, depois desigualdade, resto em INCLUDE) sem olhar os índices que já existem, sem escolher a melhor
        ordem das colunas-chave e sem propor índice filtrado. Compare com <code>sys.indexes</code> da tabela e
        renomeie para o padrão da casa antes de aplicar.
      </>
    ),
  });
  items.push({
    icon: Clock,
    text: (
      <>
        <strong>Atenção ao tempo de restart:</strong> essa lista acumula desde o último restart do SQL Server e o
        próprio cache do otimizador. Servidor reiniciado há pouco subestima o score — rode a varredura de novo depois
        de alguns dias de uso normal antes de tirar conclusão.
      </>
    ),
  });
  items.push({
    icon: ShieldCheck,
    text: (
      <>
        <strong>Boa prática:</strong> teste em homologação e crie com{" "}
        <code>CREATE INDEX ... WITH (ONLINE = ON)</code> (Enterprise) para não travar a tabela em produção. Depois
        confirme o ganho comparando o plano de execução antes e depois — e volte aqui: o índice criado deve sumir
        desta lista na próxima varredura.
      </>
    ),
  });

  const columns: Column<MissingIndex>[] = [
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
      sortValue: (r) => r.improvement_score,
      render: (r) => (
        <Badge color={severityColor(missingSeverity(r.improvement_score))}>{fmtDec(r.improvement_score)}</Badge>
      ),
    },
    {
      key: "avg_impact_pct",
      header: "Impacto %",
      align: "right",
      mono: true,
      sortValue: (r) => r.avg_impact_pct,
      render: (r) => `${fmtDec(r.avg_impact_pct)}%`,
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
      sortValue: (r) => r.equality_columns || "",
      render: (r) => <code className="font-mono text-[11px] text-muted">{r.equality_columns || "—"}</code>,
    },
    {
      key: "inequality_columns",
      header: "Colunas (desig.)",
      sortValue: (r) => r.inequality_columns || "",
      render: (r) => <code className="font-mono text-[11px] text-muted">{r.inequality_columns || "—"}</code>,
    },
    {
      key: "included_columns",
      header: "Include",
      sortValue: (r) => r.included_columns || "",
      render: (r) => <code className="font-mono text-[11px] text-muted">{r.included_columns || "—"}</code>,
    },
    {
      key: "ddl",
      header: "DDL sugerido",
      width: 140,
      sortValue: (r) => r.suggested_ddl || "",
      render: (r) => (
        <button
          disabled={!r.suggested_ddl}
          onClick={(e) => {
            e.stopPropagation();
            onShowQuery(
              <>
                <ClipboardList size={15} /> {r.database_name}.{r.table_name} — índice sugerido
              </>,
              r.suggested_ddl
            );
          }}
          className="rounded border border-border px-2 py-1 text-xs text-fg hover:bg-panel-2 disabled:opacity-40"
        >
          Ver DDL
        </button>
      ),
    },
  ];

  return (
    <div>
      <SuggestionPanel
        title={
          <>
            <Lightbulb size={15} /> Análise de índices ausentes — {rows.length} sugestão(ões) · maior score{" "}
            {Math.round(topScore).toLocaleString("pt-BR")}
          </>
        }
        items={items}
      />
      <div className="mb-3.5 flex items-center gap-2">
        <span className="font-display text-lg font-bold uppercase tracking-wide">Índices ausentes</span>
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

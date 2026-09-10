"use client";

import { CheckCircle2, AlertTriangle, XCircle, Clock, ShieldCheck, Lightbulb } from "lucide-react";
import DataTable, { type Column } from "@/components/DataTable";
import Badge from "@/components/Badge";
import SuggestionPanel, { type SuggestionItem } from "@/components/SuggestionPanel";
import type { UnusedIndex } from "@/lib/types";
import { fmtDec } from "@/lib/format";

function sizeSeverity(mb: number): "red" | "warn" | "ok" {
  if (mb > 100) return "red";
  if (mb > 10) return "warn";
  return "ok";
}

function recommendation(updates: number): { label: string; icon: typeof CheckCircle2; color: "ok" | "warn" | "red" } {
  if (updates <= 1000) return { label: "Remover", icon: CheckCircle2, color: "ok" };
  if (updates <= 10000) return { label: "Avaliar", icon: AlertTriangle, color: "warn" };
  return { label: "Manter", icon: XCircle, color: "red" };
}

export default function UnusedIndexesTab({ rows }: { rows: UnusedIndex[] }) {
  const highUpdate = rows.filter((r) => r.user_updates > 10000);
  const safeDrop = rows.filter((r) => r.user_updates <= 1000);
  const mediumRisk = rows.filter((r) => r.user_updates > 1000 && r.user_updates <= 10000);
  const spaceWasted = rows.reduce((s, r) => s + (r.index_size_mb || 0), 0);
  const spaceTxt = spaceWasted >= 1024 ? `${(spaceWasted / 1024).toFixed(2)} GB` : `${Math.round(spaceWasted)} MB`;

  const items: SuggestionItem[] = [];
  if (safeDrop.length > 0) {
    items.push({
      icon: CheckCircle2,
      text: (
        <>
          <strong>Recomendado remover ({safeDrop.length}):</strong> índices com menos de 1.000 updates e zero leituras.
          Custo de manutenção baixo, sem benefício detectado. Use o botão <strong>Drop</strong> na tabela, mas sempre
          valide em homologação antes de aplicar em produção.
        </>
      ),
    });
  }
  if (mediumRisk.length > 0) {
    items.push({
      icon: AlertTriangle,
      tone: "warn",
      text: (
        <>
          <strong>Avaliar com cuidado ({mediumRisk.length}):</strong> entre 1.000 e 10.000 updates — índices que custam
          escrita mas não ajudam em leituras. Verifique relatórios mensais/sazonais antes de remover, pois as DMVs
          resetam no restart.
        </>
      ),
    });
  }
  if (highUpdate.length > 0) {
    items.push({
      icon: XCircle,
      tone: "critical",
      text: (
        <>
          <strong>Não remover agora ({highUpdate.length}):</strong> acima de 10.000 updates — atualizados com
          frequência. Mesmo sem leituras nas DMVs, o servidor pode ter reiniciado recentemente. Monitore por mais
          tempo antes de decidir.
        </>
      ),
    });
  }
  items.push({
    icon: Clock,
    text: (
      <>
        <strong>Atenção ao tempo de restart:</strong> as DMVs acumulam dados desde o último restart do SQL Server. Se
        o servidor reiniciou há poucos dias, índices usados em relatórios mensais podem aparecer erroneamente como
        &quot;não usados&quot;.
      </>
    ),
  });
  items.push({
    icon: ShieldCheck,
    text: (
      <>
        <strong>Boa prática:</strong> antes de dropar, use <code>ALTER INDEX IX_nome ON tabela DISABLE</code> para
        desabilitar sem remover. Monitore por 30 dias — se nada quebrar, execute o DROP com segurança.
      </>
    ),
  });

  const columns: Column<UnusedIndex>[] = [
    {
      key: "database_name",
      header: "Banco",
      sortValue: (r) => r.database_name,
      render: (r) => <Badge color="blue">{r.database_name}</Badge>,
    },
    { key: "table_name", header: "Tabela", sortValue: (r) => r.table_name, render: (r) => r.table_name },
    { key: "index_name", header: "Índice", mono: true, sortValue: (r) => r.index_name, render: (r) => r.index_name },
    { key: "type_desc", header: "Tipo", sortValue: (r) => r.type_desc, render: (r) => r.type_desc },
    {
      key: "user_updates",
      header: "Updates",
      align: "right",
      sortValue: (r) => r.user_updates,
      render: (r) => {
        const rec = recommendation(r.user_updates);
        return (
          <span className="flex items-center justify-end gap-1.5">
            {r.user_updates.toLocaleString("pt-BR")}
            <Badge color={rec.color} small>
              <span className="flex items-center gap-0.5">
                <rec.icon size={10} />
                {rec.label}
              </span>
            </Badge>
          </span>
        );
      },
    },
    {
      key: "index_size_mb",
      header: "Tamanho (MB)",
      align: "right",
      sortValue: (r) => r.index_size_mb,
      render: (r) => <Badge color={sizeSeverity(r.index_size_mb)}>{fmtDec(r.index_size_mb)}</Badge>,
    },
  ];

  return (
    <div>
      <SuggestionPanel
        title={
          <>
            <Lightbulb size={15} /> Análise de índices não usados — {rows.length} encontrado(s) · {spaceTxt} ocupados
          </>
        }
        items={items}
      />
      <div className="mb-3.5 flex items-center gap-2">
        <span className="font-display text-lg font-bold uppercase tracking-wide">Índices não usados</span>
        <span className="text-[11px] font-normal text-muted">
          0 seeks + scans + lookups desde o último restart — clique nas colunas para ordenar
        </span>
      </div>
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(r, i) => `${r.database_name}-${r.index_name}-${i}`}
        defaultSortKey="user_updates"
        emptyMessage="Nenhum índice não utilizado identificado."
      />
    </div>
  );
}

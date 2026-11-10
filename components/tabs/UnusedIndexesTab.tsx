"use client";

import { CheckCircle2, AlertTriangle, XCircle, Clock, ShieldCheck, Lightbulb, Hourglass } from "lucide-react";
import DataTable, { type Column } from "@/components/DataTable";
import Badge, { severityColor } from "@/components/Badge";
import SuggestionPanel, { type SuggestionItem } from "@/components/SuggestionPanel";
import type { UnusedIndex } from "@/lib/types";
import { fmtDec } from "@/lib/format";
import { RULES, unusedRecommendation, unusedSizeSeverity } from "@/lib/rules";

const U = RULES.unused;
const n = (v: number) => v.toLocaleString("pt-BR");

const REC_ICON = { critical: XCircle, warn: AlertTriangle, ok: CheckCircle2, neutral: Hourglass } as const;

export default function UnusedIndexesTab({ rows, uptimeDays }: { rows: UnusedIndex[]; uptimeDays: number | null }) {
  const withRec = rows.map((r) => ({ r, rec: unusedRecommendation(r, uptimeDays) }));
  const count = (s: string) => withRec.filter((x) => x.rec.severity === s).length;
  const high = count("critical");
  const medium = count("warn");
  const low = count("ok");
  const spaceWasted = rows.reduce((s, r) => s + (r.index_size_mb || 0), 0);
  const spaceTxt = spaceWasted >= 1024 ? `${(spaceWasted / 1024).toFixed(2)} GB` : `${Math.round(spaceWasted)} MB`;

  const items: SuggestionItem[] = [];

  if (uptimeDays === null) {
    items.push({
      icon: Clock,
      tone: "warn",
      text: (
        <>
          <strong>Tempo ligado desconhecido:</strong> esta varredura não registrou há quanto tempo o SQL Server está
          no ar (varredura antiga ou sem permissão em <code>sys.dm_os_sys_info</code>). Confirme antes de remover:
          as estatísticas de uso zeram a cada restart.
        </>
      ),
    });
  } else if (uptimeDays < U.minUptimeDays) {
    items.push({
      icon: Hourglass,
      tone: "critical",
      text: (
        <>
          <strong>Ainda não dá para concluir:</strong> o SQL Server está ligado há {fmtDec(uptimeDays, 1)} dia(s) —
          menos de {U.minUptimeDays}. As estatísticas de uso zeram no restart, então todos os índices aparecem como
          &quot;Aguardar&quot;. Varra de novo depois de pelo menos {U.reliableUptimeDays} dias de uso normal.
        </>
      ),
    });
  } else if (uptimeDays < U.reliableUptimeDays) {
    items.push({
      icon: Clock,
      tone: "warn",
      text: (
        <>
          <strong>Evidência parcial:</strong> SQL Server ligado há {fmtDec(uptimeDays, 1)} dias. Um índice usado só
          no fechamento mensal pode ainda não ter sido lido — confira rotinas mensais antes de remover.
        </>
      ),
    });
  } else {
    items.push({
      icon: Clock,
      text: (
        <>
          <strong>Janela de observação:</strong> SQL Server ligado há {fmtDec(uptimeDays, 1)} dias — tempo
          suficiente para cobrir ao menos um ciclo mensal. Rotinas trimestrais/anuais ainda podem não ter rodado.
        </>
      ),
    });
  }

  if (high > 0) {
    items.push({
      icon: XCircle,
      tone: "critical",
      text: (
        <>
          <strong>Remover primeiro ({high}):</strong> zero leituras e mais de {n(U.highUpdates)} atualizações ou mais
          de {n(U.sizeCriticalMb)} MB. Cada INSERT/UPDATE/DELETE na tabela paga para manter esse índice, e ele nunca
          foi usado para ler — é onde a remoção mais devolve.
        </>
      ),
    });
  }
  if (medium > 0) {
    items.push({
      icon: AlertTriangle,
      tone: "warn",
      text: (
        <>
          <strong>Remover ({medium}):</strong> zero leituras, entre {n(U.mediumUpdates)} e {n(U.highUpdates)}{" "}
          atualizações ou entre {n(U.sizeWarnMb)} e {n(U.sizeCriticalMb)} MB. Custo moderado, sem benefício observado.
        </>
      ),
    });
  }
  if (low > 0) {
    items.push({
      icon: CheckCircle2,
      text: (
        <>
          <strong>Baixo impacto ({low}):</strong> zero leituras, mas pouca escrita e pouco espaço. Remover dá pouco
          ganho — trate depois dos de cima.
        </>
      ),
    });
  }
  items.push({
    icon: ShieldCheck,
    text: (
      <>
        <strong>Boa prática:</strong> antes de dropar, use <code>ALTER INDEX [nome] ON [schema].[tabela] DISABLE</code>{" "}
        para desativar sem perder a definição. Monitore por 30 dias; se nada piorar, execute o DROP. Para voltar atrás,{" "}
        <code>ALTER INDEX ... REBUILD</code> reativa o índice. Índices usados por hints (<code>WITH (INDEX=...)</code>)
        ou por FOREIGN KEY em deletes na tabela pai merecem checagem extra.
      </>
    ),
  });

  const recOf = (r: UnusedIndex) => unusedRecommendation(r, uptimeDays);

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
      mono: true,
      sortValue: (r) => r.user_updates,
      render: (r) => n(r.user_updates),
    },
    {
      key: "index_size_mb",
      header: "Tamanho (MB)",
      align: "right",
      sortValue: (r) => r.index_size_mb,
      render: (r) => <Badge color={severityColor(unusedSizeSeverity(r.index_size_mb))}>{fmtDec(r.index_size_mb)}</Badge>,
    },
    {
      key: "recommendation",
      header: "Recomendação",
      width: 150,
      sortValue: (r) => ({ critical: 3, warn: 2, ok: 1, neutral: 0 })[recOf(r).severity],
      render: (r) => {
        const rec = recOf(r);
        const Icon = REC_ICON[rec.severity];
        return (
          <span title={rec.reason}>
            <Badge color={severityColor(rec.severity)}>
              <span className="flex items-center gap-1">
                <Icon size={11} />
                {rec.label}
              </span>
            </Badge>
          </span>
        );
      },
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
      <div className="mb-3.5 flex flex-wrap items-center gap-2">
        <span className="font-display text-lg font-bold uppercase tracking-wide">Índices não usados</span>
        <span className="text-[11px] font-normal text-muted">
          não clusterizados, sem PK/UNIQUE, com 0 seeks + scans + lookups desde o último restart — até{" "}
          {RULES.scan.topUnusedIndexesPerDb} por banco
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

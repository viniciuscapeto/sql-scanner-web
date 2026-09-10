"use client";

import type { ScanResult, TabKey } from "@/lib/types";
import { fmtDec } from "@/lib/format";

function formatMb(mb: number): string {
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB`;
  return `${fmtDec(mb)} MB`;
}

/**
 * `improvement_score` (e outros números "de esforço") não tem unidade e pode chegar na
 * casa dos bilhões — mostrar o valor cru ("10298948234") ou abreviar só uma vez ("10298948k")
 * é ilegível pra quem não conhece a métrica. Isso escalona em mil/milhão/bilhão por extenso,
 * do jeito que alguém leria em voz alta.
 */
function formatBig(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 1_000_000_000) return `${(n / 1_000_000_000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} bi`;
  if (abs >= 1_000_000) return `${(n / 1_000_000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mi`;
  if (abs >= 1_000) return `${(n / 1_000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mil`;
  return Math.round(n).toLocaleString("pt-BR");
}

const TONE_TEXT = {
  accent: "text-accent",
  accent2: "text-accent2",
  warn: "text-warn",
  critical: "text-critical",
  ok: "text-ok",
} as const;

const TONE_BORDER = {
  accent: "border-l-accent",
  accent2: "border-l-accent2",
  warn: "border-l-warn",
  critical: "border-l-critical",
  ok: "border-l-ok",
} as const;

type Tone = keyof typeof TONE_TEXT;

interface Card {
  key: string;
  label: string;
  value: string;
  foot?: string;
  tone: Tone;
  /** 0 = informativo. Quanto maior, mais urgente — decide quem vira o painel grande. */
  urgency: number;
  /** Pra onde o clique no card leva. */
  goTo: TabKey;
}

export default function OverviewGrid({ result, onNavigate }: { result: ScanResult; onNavigate: (key: TabKey) => void }) {
  const blocked = result.connections.filter((c) => c.blocking_session_id > 0);
  const totalSpaceMb = result.db_sizes.reduce((acc, d) => acc + d.total_size_mb, 0);
  const dbCount = Object.keys(result.table_space).length;
  const integrityIssues = result.integrity.filter((r) => r.status !== "OK");
  const topMissing = result.missing_indexes[0]; // varredura já devolve ordenado por score
  const worstSlow = result.slow_queries[0];

  const topMissingWhere = topMissing
    ? topMissing.table_name
      ? `${topMissing.database_name}.${topMissing.table_name}`
      : topMissing.database_name
    : undefined;

  const cards: Card[] = [
    {
      key: "blocked",
      label: "Bloqueios ativos",
      value: String(blocked.length),
      foot: blocked[0]
        ? `Sessão ${blocked[0].session_id} travada pela ${blocked[0].blocking_session_id} em ${blocked[0].database_name}`
        : "Nenhuma sessão travando outra agora",
      tone: blocked.length > 0 ? "critical" : "ok",
      urgency: blocked.length > 0 ? 4 : 0,
      goTo: "conns",
    },
    {
      key: "integrity",
      label: "Integridade",
      value: integrityIssues.length > 0 ? `${integrityIssues.length} alerta(s)` : "OK",
      foot: integrityIssues[0] ? `Problema em ${integrityIssues[0].database_name} (${integrityIssues[0].status})` : "Nenhum problema encontrado",
      tone: integrityIssues.length > 0 ? "critical" : "ok",
      urgency: integrityIssues.length > 0 ? 4 : 0,
      goTo: "integrity",
    },
    {
      key: "missing",
      label: "Índices ausentes",
      value: String(result.missing_indexes.length),
      foot: topMissing ? `Maior ganho: ${topMissingWhere} (${formatBig(topMissing.improvement_score)})` : "Nenhum sugerido",
      tone: topMissing && topMissing.improvement_score > 100000 ? "critical" : result.missing_indexes.length > 0 ? "warn" : "ok",
      urgency: topMissing && topMissing.improvement_score > 100000 ? 3 : result.missing_indexes.length > 0 ? 1 : 0,
      goTo: "missing",
    },
    {
      key: "slow",
      label: "Queries lentas",
      value: String(result.slow_queries.length),
      foot: worstSlow
        ? `Pico: ${fmtDec(worstSlow.avg_elapsed_ms)}ms em ${worstSlow.database_name}`
        : "Nenhuma acima do limite",
      tone: result.slow_queries.length > 0 ? "warn" : "ok",
      urgency: result.slow_queries.length > 20 ? 2 : result.slow_queries.length > 0 ? 1 : 0,
      goTo: "slow",
    },
    {
      key: "unused",
      label: "Índices não usados",
      value: String(result.unused_indexes.length),
      tone: "accent2",
      urgency: 0,
      goTo: "unused",
    },
    {
      key: "space",
      label: "Espaço total",
      value: formatMb(totalSpaceMb),
      foot: `${dbCount} banco(s) varrido(s)`,
      tone: "accent2",
      urgency: 0,
      goTo: "space",
    },
    { key: "dbs", label: "Bancos varridos", value: String(dbCount), tone: "accent", urgency: 0, goTo: "space" },
    {
      key: "conns",
      label: "Conexões ativas",
      value: String(result.connections.length),
      tone: "accent",
      urgency: 0,
      goTo: "conns",
    },
  ];

  // Ordenação estável: o mais urgente vira o painel grande (2x2); se houver um segundo
  // problema real, ele ganha um painel médio (2x1); o resto fica pequeno, na ordem original.
  const sorted = [...cards].sort((a, b) => b.urgency - a.urgency);
  const [hero, second, ...rest] = sorted;
  const hasSecondaryAlert = (second?.urgency ?? 0) > 0;
  const mediumCard = hasSecondaryAlert ? second : undefined;
  const smallCards = hasSecondaryAlert ? rest : sorted.slice(1);

  return (
    <div className="grid grid-cols-2 gap-3 auto-rows-[minmax(84px,auto)] sm:grid-cols-4">
      <OverviewTile card={hero} size="hero" onClick={() => onNavigate(hero.goTo)} />
      {mediumCard && <OverviewTile card={mediumCard} size="medium" onClick={() => onNavigate(mediumCard.goTo)} />}
      {smallCards.map((c) => (
        <OverviewTile key={c.key} card={c} size="small" onClick={() => onNavigate(c.goTo)} />
      ))}
    </div>
  );
}

function OverviewTile({ card, size, onClick }: { card: Card; size: "hero" | "medium" | "small"; onClick: () => void }) {
  const span = size === "hero" ? "col-span-2 row-span-2" : "col-span-2 sm:col-span-2";
  return (
    <button
      type="button"
      onClick={onClick}
      title={`Ver ${card.label.toLowerCase()}`}
      className={`flex flex-col justify-between border border-l-4 border-border bg-panel-2 p-3 text-left transition-[background-color,transform] duration-150 hover:-translate-y-0.5 hover:bg-panel active:translate-y-0 active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${
        TONE_BORDER[card.tone]
      } ${size === "small" ? "col-span-1" : span}`}
    >
      <div className="text-[11px] uppercase tracking-wide text-muted">{card.label}</div>
      <div
        className={`font-display font-bold tabular-nums ${TONE_TEXT[card.tone]} ${
          size === "hero" ? "text-5xl sm:text-6xl" : size === "medium" ? "text-3xl" : "text-2xl"
        }`}
      >
        {card.value}
      </div>
      {card.foot && <div className="truncate text-[11px] text-muted">{card.foot}</div>}
    </button>
  );
}

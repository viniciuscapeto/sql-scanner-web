"use client";

import type { ScanResult, TabKey } from "@/lib/types";
import { fmtDec } from "@/lib/format";
import { RULES, integritySeverity, isBlocked, slowSeverity, summarizeScan, topMissing } from "@/lib/rules";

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
  const s = summarizeScan(result);
  const blocked = result.connections.filter(isBlocked);
  const integrityIssues = result.integrity.filter((r) => r.status !== "OK");
  const integrityCritical = integrityIssues.some((r) => integritySeverity(r) === "critical");
  const backupIssues = (result.backups ?? []).filter((r) => r.status !== "OK");
  const backupCritical = backupIssues.some((r) => r.severity === "critical");
  const best = topMissing(result.missing_indexes);
  const worstSlow = result.slow_queries.reduce<(typeof result.slow_queries)[number] | undefined>(
    (w, q) => (!w || q.avg_elapsed_ms > w.avg_elapsed_ms ? q : w),
    undefined
  );
  const slowCritical = worstSlow ? slowSeverity(worstSlow.avg_elapsed_ms) === "critical" : false;

  const bestWhere = best ? (best.table_name ? `${best.database_name}.${best.table_name}` : best.database_name) : undefined;

  const cards: Card[] = [
    {
      key: "blocked",
      label: "Bloqueios ativos",
      value: String(blocked.length),
      foot: blocked[0]
        ? `Sessão ${blocked[0].session_id} travada pela ${blocked[0].blocking_session_id} em ${blocked[0].database_name}`
        : "Nenhuma sessão travando outra no momento da varredura",
      tone: blocked.length > 0 ? "critical" : "ok",
      urgency: blocked.length > 0 ? 4 : 0,
      goTo: "conns",
    },
    {
      key: "integrity",
      label: "Integridade",
      value: integrityIssues.length > 0 ? `${integrityIssues.length} alerta(s)` : "OK",
      foot: integrityIssues[0]
        ? `${integrityIssues[0].database_name}: ${integrityIssues[0].status}`
        : "Nenhum problema encontrado",
      tone: integrityCritical ? "critical" : integrityIssues.length > 0 ? "warn" : "ok",
      urgency: integrityCritical ? 4 : integrityIssues.length > 0 ? 2 : 0,
      goTo: "integrity",
    },
    // Varreduras antigas não têm backups: o card some em vez de mostrar um "OK" falso.
    ...(result.backups
      ? [
          {
            key: "backups",
            label: "Backups",
            value: backupIssues.length > 0 ? `${backupIssues.length} alerta(s)` : "OK",
            foot: backupIssues[0]
              ? `${backupIssues[0].database_name}: ${backupIssues[0].status}`
              : "Todos os bancos com backup em dia",
            tone: (backupCritical ? "critical" : backupIssues.length > 0 ? "warn" : "ok") as Tone,
            urgency: backupCritical ? 4 : backupIssues.length > 0 ? 2 : 0,
            goTo: "backups" as TabKey,
          },
        ]
      : []),
    {
      key: "missing",
      label: "Índices ausentes",
      value: String(s.missing_listed),
      foot: best
        ? `${s.missing_high} de alta prioridade · maior ganho: ${bestWhere} (${formatBig(best.improvement_score)})`
        : "Nenhum sugerido",
      tone: s.missing_high > 0 ? "critical" : s.missing_listed > 0 ? "warn" : "ok",
      urgency: s.missing_high > 0 ? 3 : s.missing_listed > 0 ? 1 : 0,
      goTo: "missing",
    },
    {
      key: "slow",
      label: `Queries lentas (≥ ${RULES.slow.warnMs / 1000}s)`,
      value: String(s.slow_over_threshold),
      foot: worstSlow
        ? `Maior média: ${fmtDec(worstSlow.avg_elapsed_ms)} ms em ${worstSlow.database_name} · ${s.slow_listed} no ranking`
        : "Nenhuma query no cache de planos",
      tone: slowCritical ? "critical" : s.slow_over_threshold > 0 ? "warn" : "ok",
      urgency: slowCritical ? 3 : s.slow_over_threshold > 0 ? 1 : 0,
      goTo: "slow",
    },
    {
      key: "unused",
      label: "Índices não usados",
      value: String(s.unused_listed),
      foot: s.unused_listed > 0 ? `${formatMb(s.unused_mb)} ocupados` : undefined,
      tone: "accent2",
      urgency: 0,
      goTo: "unused",
    },
    {
      key: "space",
      label: "Espaço total",
      value: formatMb(s.total_size_mb),
      foot: "dados + log dos bancos selecionados",
      tone: "accent2",
      urgency: 0,
      goTo: "space",
    },
    { key: "dbs", label: "Bancos analisados", value: String(s.dbs_scanned), tone: "accent", urgency: 0, goTo: "space" },
    {
      key: "conns",
      label: "Sessões de usuário",
      value: String(s.sessions),
      foot: `${s.running_sessions} executando agora`,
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

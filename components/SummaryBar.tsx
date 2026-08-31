"use client";

import type { ScanResult } from "@/lib/types";

function formatMb(mb: number): string {
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB`;
  return `${mb.toLocaleString("pt-BR")} MB`;
}

const COLOR_CLASS = {
  accent: "text-accent",
  accent2: "text-accent2",
  warn: "text-warn",
  critical: "text-critical",
  ok: "text-ok",
} as const;

interface Card {
  label: string;
  value: string;
  color: keyof typeof COLOR_CLASS;
}

export default function SummaryBar({ result }: { result: ScanResult }) {
  const blocked = result.connections.filter((c) => c.blocking_session_id > 0).length;
  const totalSpaceMb = result.db_sizes.reduce((acc, d) => acc + d.total_size_mb, 0);
  const dbCount = Object.keys(result.table_space).length;
  const integrityIssues = result.integrity.filter((r) => r.status !== "OK").length;

  const cards: Card[] = [
    { label: "Queries lentas", value: String(result.slow_queries.length), color: "accent" },
    { label: "Índices ausentes", value: String(result.missing_indexes.length), color: "warn" },
    { label: "Índices não usados", value: String(result.unused_indexes.length), color: "accent2" },
    { label: "Espaço total", value: formatMb(totalSpaceMb), color: "accent2" },
    { label: "Bancos varridos", value: String(dbCount), color: "accent" },
    { label: "Conexões ativas", value: String(result.connections.length), color: "accent" },
    { label: "Bloqueios", value: String(blocked), color: blocked > 0 ? "critical" : "ok" },
    {
      label: "Integridade",
      value: integrityIssues > 0 ? `${integrityIssues} alerta(s)` : "OK",
      color: integrityIssues > 0 ? "critical" : "ok",
    },
  ];

  return (
    <div className="grid grid-cols-2 gap-3 border-b border-border bg-bg p-4 sm:grid-cols-4 lg:grid-cols-8">
      {cards.map((c) => (
        <div key={c.label} className="rounded-[10px] border border-border bg-panel-2 p-3">
          <div className={`text-2xl font-bold ${COLOR_CLASS[c.color]}`}>{c.value}</div>
          <div className="mt-1 text-[11px] uppercase tracking-wide text-muted">{c.label}</div>
        </div>
      ))}
    </div>
  );
}

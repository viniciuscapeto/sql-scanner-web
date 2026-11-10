"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ClipboardList,
  RefreshCw,
  TrendingUp,
  Scale,
  Eye,
  Trash2,
  FolderOpen,
  CheckCircle2,
  XCircle,
  Turtle,
  Search,
  Link2,
  HardDrive,
  ShieldAlert,
  AlertTriangle,
  type LucideIcon,
} from "lucide-react";
import HistoryChart, { type ChartPoint } from "@/components/HistoryChart";
import Badge from "@/components/Badge";
import type { Theme } from "@/hooks/useTheme";
import type { ScanResult, ScanSummary } from "@/lib/types";
import { RULES, type ScanSummaryMetrics } from "@/lib/rules";

const CHART_POINTS = 20;

interface CompareMetric {
  icon: LucideIcon;
  label: string;
  a: number;
  b: number;
  unit?: string;
  /** Aumento não é necessariamente ruim (ex.: número de sessões) — sem cor. */
  neutral?: boolean;
}

interface CompareData {
  labelA: string;
  labelB: string;
  differentServers: boolean;
  metrics: CompareMetric[];
}

function metricsFor(a: ScanSummaryMetrics, b: ScanSummaryMetrics): CompareMetric[] {
  return [
    { icon: Turtle, label: `Queries lentas (≥ ${RULES.slow.warnMs / 1000}s)`, a: a.slow_over_threshold, b: b.slow_over_threshold },
    { icon: Turtle, label: "Maior média de query (ms)", a: Math.round(a.slow_peak_avg_ms), b: Math.round(b.slow_peak_avg_ms) },
    { icon: Search, label: "Índices ausentes — alta prioridade", a: a.missing_high, b: b.missing_high },
    { icon: Search, label: "Índices ausentes — listados", a: a.missing_listed, b: b.missing_listed },
    { icon: Trash2, label: "Índices não usados", a: a.unused_listed, b: b.unused_listed },
    { icon: ShieldAlert, label: "Alertas de integridade", a: a.integrity_alerts, b: b.integrity_alerts },
    { icon: Link2, label: "Sessões bloqueadas", a: a.blocked_sessions, b: b.blocked_sessions },
    { icon: Link2, label: "Sessões de usuário", a: a.sessions, b: b.sessions, neutral: true },
    { icon: HardDrive, label: "Tamanho total", a: a.total_size_mb, b: b.total_size_mb, unit: "gb", neutral: true },
  ];
}

export default function HistoryTab({
  onOpenScan,
  showToast,
  theme,
}: {
  onOpenScan: (result: ScanResult) => void;
  showToast: (msg: string, err?: boolean, icon?: LucideIcon) => void;
  theme: Theme;
}) {
  const [scans, setScans] = useState<ScanSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [chartServer, setChartServer] = useState<string>("");
  const [compareIds, setCompareIds] = useState<number[]>([]);
  const [compareData, setCompareData] = useState<CompareData | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editValue, setEditValue] = useState("");

  async function load() {
    setLoading(true);
    try {
      const res = await fetch("/api/history");
      const data = await res.json();
      if (!data.ok) {
        showToast(data.error, true);
        return;
      }
      const list: ScanSummary[] = data.scans;
      setScans(list);
      setChartServer((cur) => cur || list[0]?.server || "");
    } catch (e) {
      showToast((e as Error).message, true);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const servers = useMemo(() => [...new Set(scans.map((s) => s.server))], [scans]);

  // Um servidor por vez: misturar instâncias diferentes na mesma linha não diz nada.
  const chartPoints: ChartPoint[] = useMemo(
    () =>
      scans
        .filter((s) => s.server === chartServer && s.summary)
        .slice(0, CHART_POINTS)
        .reverse()
        .map((s) => ({
          scan: s,
          slowCount: s.summary!.slow_over_threshold,
          missingCount: s.summary!.missing_high,
          blockedCount: s.summary!.blocked_sessions,
        })),
    [scans, chartServer]
  );

  async function openScan(id: number) {
    const r = await fetch(`/api/history/${id}`).then((x) => x.json());
    if (!r.ok) {
      showToast(r.error, true);
      return;
    }
    onOpenScan(r.data as ScanResult);
    showToast(`Carregado: ${r.label}`, false, FolderOpen);
  }

  async function deleteScan(id: number) {
    if (!confirm("Excluir esta varredura do histórico?")) return;
    const r = await fetch(`/api/history/${id}`, { method: "DELETE" }).then((x) => x.json());
    if (!r.ok) {
      showToast(r.error, true);
      return;
    }
    showToast("Removido", false, Trash2);
    load();
  }

  async function saveLabel(id: number) {
    const r = await fetch(`/api/history/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ label: editValue }),
    }).then((x) => x.json());
    setEditingId(null);
    if (!r.ok) {
      showToast(r.error, true);
      return;
    }
    showToast("Rótulo atualizado", false, CheckCircle2);
    load();
  }

  function toggleCompare(id: number) {
    setCompareData(null);
    setCompareIds((ids) => {
      if (ids.includes(id)) return ids.filter((x) => x !== id);
      if (ids.length >= 2) return [ids[1], id];
      return [...ids, id];
    });
  }

  function compareScans() {
    if (compareIds.length !== 2) return;
    // A = a mais antiga (id menor), B = a mais recente, independente da ordem do clique.
    const [a, b] = [...compareIds].sort((x, y) => x - y).map((id) => scans.find((s) => s.id === id));
    if (!a?.summary || !b?.summary) {
      showToast("Resumo indisponível para uma das varreduras", true, XCircle);
      return;
    }
    setCompareData({
      labelA: a.label || a.scanned_at,
      labelB: b.label || b.scanned_at,
      differentServers: a.server !== b.server,
      metrics: metricsFor(a.summary, b.summary),
    });
  }

  if (loading) return <p className="text-sm text-muted">Carregando histórico…</p>;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 font-display text-lg font-bold uppercase tracking-wide">
          <ClipboardList size={16} /> Histórico de Varreduras
        </div>
        <button
          onClick={load}
          className="flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs font-medium text-fg hover:bg-panel-2"
        >
          <RefreshCw size={13} /> Atualizar
        </button>
      </div>

      <div className="rounded-[var(--radius-card)] border border-border bg-panel-2 p-4">
        <div className="mb-3.5 flex flex-wrap items-center gap-2">
          <TrendingUp size={16} />
          <span className="font-display text-lg font-bold uppercase tracking-wide">Evolução</span>{" "}
          <span className="text-[11px] font-normal text-muted">últimas {CHART_POINTS} varreduras do servidor</span>
          {servers.length > 0 && (
            <select
              value={chartServer}
              onChange={(e) => setChartServer(e.target.value)}
              className="ml-auto rounded-md border border-border bg-bg px-2 py-1 font-mono text-xs text-fg outline-none focus:border-accent"
            >
              {servers.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          )}
        </div>
        <HistoryChart points={chartPoints} theme={theme} />
      </div>

      <div>
        <div className="mb-2 flex items-center justify-between">
          <h3 className="flex items-center gap-2">
            <Scale size={16} />
            <span className="font-display text-lg font-bold uppercase tracking-wide">Comparar duas varreduras</span>{" "}
            <span className="text-[11px] font-normal text-muted">selecione duas na lista abaixo</span>
          </h3>
          {compareIds.length === 2 && (
            <button
              onClick={compareScans}
              className="rounded-md bg-accent px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90"
            >
              Comparar selecionadas
            </button>
          )}
        </div>

        {compareData?.differentServers && (
          <p className="mb-2 flex items-center gap-1.5 text-xs text-warn">
            <AlertTriangle size={13} /> As duas varreduras são de servidores diferentes — a variação não indica
            melhora nem piora.
          </p>
        )}
        {compareData && (
          <div className="mb-3 overflow-auto rounded-md border border-border">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-panel-2 text-left text-muted">
                  <th className="px-3 py-2 text-[11px] uppercase tracking-wide">Métrica</th>
                  <th className="px-3 py-2 text-accent">A — {compareData.labelA}</th>
                  <th className="px-3 py-2 text-accent2">B — {compareData.labelB}</th>
                  <th className="px-3 py-2 text-muted">Variação (A→B)</th>
                </tr>
              </thead>
              <tbody>
                {compareData.metrics.map((m) => {
                  const fmt = (v: number) => (m.unit === "gb" ? `${(v / 1024).toFixed(2)} GB` : v.toLocaleString("pt-BR"));
                  const d = m.b - m.a;
                  const pct = m.a !== 0 ? ((d / m.a) * 100).toFixed(0) : "–";
                  const color = m.neutral || d === 0 ? "text-muted" : d > 0 ? "text-critical" : "text-ok";
                  const arrow = d > 0 ? "▲" : d < 0 ? "▼" : "–";
                  return (
                    <tr key={m.label} className="border-t border-border/60">
                      <td className="flex items-center gap-1.5 px-3 py-2">
                        <m.icon size={13} /> {m.label}
                      </td>
                      <td className="px-3 py-2 tabular-nums">{fmt(m.a)}</td>
                      <td className="px-3 py-2 tabular-nums">{fmt(m.b)}</td>
                      <td className={`px-3 py-2 text-xs tabular-nums ${color}`}>
                        {arrow} {m.unit === "gb" ? fmt(Math.abs(d)) : Math.abs(d).toLocaleString("pt-BR")} ({pct}%)
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <h3 className="mb-2 text-[15px] font-semibold">Todas as varreduras salvas</h3>
        {scans.length === 0 ? (
          <p className="text-sm text-muted">Nenhuma varredura salva ainda. Realize uma varredura para começar.</p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {scans.map((s) => (
              <li
                key={s.id}
                className="flex items-center gap-3 rounded-md border border-border bg-panel-2/40 px-3 py-2"
              >
                <input
                  type="checkbox"
                  checked={compareIds.includes(s.id)}
                  onChange={() => toggleCompare(s.id)}
                  className="accent-accent"
                  title="Selecionar para comparar"
                />
                <Badge color="blue">{s.id}</Badge>
                <div className="flex-1 overflow-hidden">
                  {editingId === s.id ? (
                    <input
                      autoFocus
                      value={editValue}
                      onChange={(e) => setEditValue(e.target.value)}
                      onBlur={() => saveLabel(s.id)}
                      onKeyDown={(e) => e.key === "Enter" && saveLabel(s.id)}
                      className="w-full rounded border border-border bg-bg px-1.5 py-0.5 text-sm text-fg outline-none focus:border-accent"
                    />
                  ) : (
                    <button
                      onClick={() => {
                        setEditingId(s.id);
                        setEditValue(s.label);
                      }}
                      className="truncate text-left text-sm text-fg hover:text-accent"
                      title="Clique para renomear"
                    >
                      {s.label || s.scanned_at}
                    </button>
                  )}
                  <p className="truncate font-mono text-[11px] text-muted">
                    {s.server} · {s.scanned_at}
                  </p>
                </div>
                <button
                  onClick={() => openScan(s.id)}
                  className="flex items-center gap-1 rounded border border-border px-2 py-1 text-xs text-fg hover:bg-panel-2"
                >
                  <Eye size={12} /> Ver
                </button>
                <button
                  onClick={() => deleteScan(s.id)}
                  className="rounded border border-critical/40 p-1 text-critical hover:bg-critical/10"
                >
                  <Trash2 size={12} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

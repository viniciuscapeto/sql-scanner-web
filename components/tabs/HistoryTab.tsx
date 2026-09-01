"use client";

import { useEffect, useState } from "react";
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
  type LucideIcon,
} from "lucide-react";
import HistoryChart, { type ChartPoint } from "@/components/HistoryChart";
import Badge from "@/components/Badge";
import type { Theme } from "@/hooks/useTheme";
import type { ScanResult, ScanSummary } from "@/lib/types";

interface CompareMetric {
  icon: LucideIcon;
  label: string;
  a: number;
  b: number;
  unit?: string;
}

interface CompareData {
  labelA: string;
  labelB: string;
  metrics: CompareMetric[];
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
  const [chartPoints, setChartPoints] = useState<ChartPoint[]>([]);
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

      const sample = list.slice(0, 20).reverse();
      const points = await Promise.all(
        sample.map(async (s) => {
          const r = await fetch(`/api/history/${s.id}`).then((x) => x.json());
          const payload = r.ok ? (r.data as ScanResult) : null;
          return {
            scan: s,
            slowCount: payload?.slow_queries.length ?? 0,
            missingCount: payload?.missing_indexes.length ?? 0,
          };
        })
      );
      setChartPoints(points);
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

  async function compareScans() {
    if (compareIds.length !== 2) return;
    const [ra, rb] = await Promise.all(compareIds.map((id) => fetch(`/api/history/${id}`).then((x) => x.json())));
    if (!ra.ok || !rb.ok) {
      showToast("Erro ao carregar varreduras", true, XCircle);
      return;
    }
    const a = ra.data as ScanResult;
    const b = rb.data as ScanResult;
    const totalA = a.db_sizes.reduce((s, r) => s + r.total_size_mb, 0);
    const totalB = b.db_sizes.reduce((s, r) => s + r.total_size_mb, 0);
    setCompareData({
      labelA: ra.label || a.scanned_at,
      labelB: rb.label || b.scanned_at,
      metrics: [
        { icon: Turtle, label: "Queries Lentas", a: a.slow_queries.length, b: b.slow_queries.length },
        { icon: Search, label: "Índices Ausentes", a: a.missing_indexes.length, b: b.missing_indexes.length },
        { icon: Trash2, label: "Índices Não Usados", a: a.unused_indexes.length, b: b.unused_indexes.length },
        { icon: Link2, label: "Conexões", a: a.connections.length, b: b.connections.length },
        { icon: HardDrive, label: "Tamanho Total", a: totalA, b: totalB, unit: "gb" },
      ],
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
        <div className="mb-3.5 flex items-center gap-2">
          <TrendingUp size={16} />
          <span className="font-display text-lg font-bold uppercase tracking-wide">Evolução do dia</span>{" "}
          <span className="text-[11px] font-normal text-muted">queries lentas · índices ausentes</span>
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
                  const color = d > 0 ? "text-critical" : d < 0 ? "text-ok" : "text-muted";
                  const arrow = d > 0 ? "▲" : d < 0 ? "▼" : "–";
                  return (
                    <tr key={m.label} className="border-t border-border/60">
                      <td className="flex items-center gap-1.5 px-3 py-2">
                        <m.icon size={13} /> {m.label}
                      </td>
                      <td className="px-3 py-2 tabular-nums">{fmt(m.a)}</td>
                      <td className="px-3 py-2 tabular-nums">{fmt(m.b)}</td>
                      <td className={`px-3 py-2 text-xs tabular-nums ${color}`}>
                        {arrow} {Math.abs(d).toLocaleString("pt-BR")} ({pct}%)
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

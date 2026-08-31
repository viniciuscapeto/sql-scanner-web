"use client";

import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Tooltip,
  Legend,
} from "chart.js";
import { Line } from "react-chartjs-2";
import type { Theme } from "@/hooks/useTheme";
import type { ScanSummary } from "@/lib/types";

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Legend);

export interface ChartPoint {
  scan: ScanSummary;
  slowCount: number;
  missingCount: number;
}

const PALETTE = {
  dark: { fg: "#e8eaf0", muted: "#7a7f9a", border: "#2e3350", warn: "#f5a623", accent: "#4f8ef7" },
  light: { fg: "#0a2540", muted: "#5c7290", border: "#c7d7ec", warn: "#b7791f", accent: "#0b5cab" },
} as const;

export default function HistoryChart({ points, theme }: { points: ChartPoint[]; theme: Theme }) {
  if (points.length < 2) {
    return <p className="text-sm text-muted">Pelo menos 2 varreduras são necessárias para exibir o gráfico.</p>;
  }

  const c = PALETTE[theme];
  const labels = points.map((p) => p.scan.label || p.scan.scanned_at);

  return (
    <div className="rounded-md border border-border bg-bg p-3">
      <Line
        data={{
          labels,
          datasets: [
            {
              label: "Queries lentas",
              data: points.map((p) => p.slowCount),
              borderColor: c.warn,
              backgroundColor: c.warn,
              tension: 0.25,
            },
            {
              label: "Índices ausentes",
              data: points.map((p) => p.missingCount),
              borderColor: c.accent,
              backgroundColor: c.accent,
              tension: 0.25,
            },
          ],
        }}
        options={{
          responsive: true,
          plugins: {
            legend: { labels: { color: c.fg } },
          },
          scales: {
            x: { ticks: { color: c.muted }, grid: { color: c.border } },
            y: { ticks: { color: c.muted }, grid: { color: c.border }, beginAtZero: true },
          },
        }}
      />
    </div>
  );
}

"use client";

import { useMemo } from "react";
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
import { RULES } from "@/lib/rules";

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Legend);

export interface ChartPoint {
  scan: ScanSummary;
  slowCount: number;
  missingCount: number;
  blockedCount: number;
}

const TOKENS = ["--color-fg", "--color-muted", "--color-border", "--color-warn", "--color-accent", "--color-critical"] as const;

type Palette = { fg: string; muted: string; border: string; warn: string; accent: string; critical: string };

/**
 * O Chart.js pinta em canvas e não enxerga CSS, então as cores precisam vir como string.
 * Em vez de duplicar a paleta aqui (que era o jeito antigo e saía do lugar a cada troca de
 * tema), lê os mesmos custom properties que o resto do app usa. O `theme` entra como
 * dependência do memo só para reler quando o usuário troca de tema.
 */
function readPalette(): Palette {
  if (typeof document === "undefined") {
    return { fg: "#ecebe8", muted: "#918d86", border: "#35353d", warn: "#d1953c", accent: "#c65f3f", critical: "#e1543f" };
  }
  const style = getComputedStyle(document.documentElement);
  const [fg, muted, border, warn, accent, critical] = TOKENS.map((t) => style.getPropertyValue(t).trim());
  return { fg, muted, border, warn, accent, critical };
}

export default function HistoryChart({ points, theme }: { points: ChartPoint[]; theme: Theme }) {
  // `theme` não é lido dentro de readPalette() — é só o gatilho para reler os custom
  // properties depois que useTheme() já trocou o data-theme no <html>.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const c = useMemo(() => readPalette(), [theme]);

  if (points.length < 2) {
    return <p className="text-sm text-muted">Pelo menos 2 varreduras são necessárias para exibir o gráfico.</p>;
  }

  const labels = points.map((p) => p.scan.label || p.scan.scanned_at);

  return (
    // Altura fixa + `maintainAspectRatio: false`: sem isso o Chart.js em modo responsivo
    // usa a proporção padrão (2:1) da largura do container, e nessa aba larga isso virava
    // um gráfico bem mais alto do que o conteúdo justificava.
    <div className="relative h-[200px] rounded-md border border-border bg-bg p-3">
      <Line
        data={{
          labels,
          datasets: [
            {
              label: `Queries lentas (≥ ${RULES.slow.warnMs / 1000}s)`,
              data: points.map((p) => p.slowCount),
              borderColor: c.warn,
              backgroundColor: c.warn,
              tension: 0.25,
            },
            {
              label: "Índices ausentes (alta prioridade)",
              data: points.map((p) => p.missingCount),
              borderColor: c.accent,
              backgroundColor: c.accent,
              tension: 0.25,
            },
            {
              label: "Sessões bloqueadas",
              data: points.map((p) => p.blockedCount),
              borderColor: c.critical,
              backgroundColor: c.critical,
              tension: 0.25,
            },
          ],
        }}
        options={{
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { labels: { color: c.fg } },
          },
          scales: {
            x: { ticks: { color: c.muted }, grid: { color: c.border } },
            y: { ticks: { color: c.muted, precision: 0 }, grid: { color: c.border }, beginAtZero: true },
          },
        }}
      />
    </div>
  );
}

"use client";

import { useMemo, useRef, useState } from "react";
import { MoveHorizontal } from "lucide-react";

export interface Column<T> {
  key: string;
  header: string;
  align?: "left" | "right";
  mono?: boolean;
  width?: number;
  sortValue?: (row: T) => number | string;
  render: (row: T) => React.ReactNode;
  /**
   * Mostra um "puxador" (ícone ⇔) discreto no canto do cabeçalho, só visível ao passar o
   * mouse ali — igual ao Excel, onde a rolagem de uma coluna estreita fica escondida até
   * você precisar dela. Passar o mouse nesse puxador (ou nas células da própria coluna,
   * pra não perder o efeito ao descer o cursor) troca o corte com reticências por uma
   * rolagem horizontal de verdade, célula a célula, sem alargar a coluna pras outras.
   */
  scrollableOnHover?: boolean;
}

interface DataTableProps<T> {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T, idx: number) => string | number;
  emptyMessage?: string;
  defaultSortKey?: string;
  defaultSortDir?: "asc" | "desc";
  onRowClick?: (row: T) => void;
  rowClassName?: (row: T) => string;
  /**
   * Prioridade de fixação no topo — retorne um número pra fixar a linha acima das
   * demais (maior número primeiro) ou `null`/`undefined` pra deixá-la na ordenação
   * normal. Usado pra, por exemplo, manter queries rodando agora sempre no topo,
   * hierarquizadas por há quanto tempo estão rodando, independente da coluna
   * escolhida para ordenar o resto da tabela.
   */
  pin?: (row: T) => number | null | undefined;
}

export default function DataTable<T>({
  columns,
  rows,
  rowKey,
  emptyMessage = "Nenhum resultado.",
  defaultSortKey,
  defaultSortDir = "desc",
  onRowClick,
  rowClassName,
  pin,
}: DataTableProps<T>) {
  const [sortKey, setSortKey] = useState<string | undefined>(defaultSortKey);
  const [sortDir, setSortDir] = useState<"asc" | "desc">(defaultSortDir);
  // Chave da coluna com rolagem lateral ativa no momento (só existe enquanto o mouse está
  // sobre o puxador do cabeçalho ou sobre alguma célula dessa mesma coluna).
  const [hoverScrollKey, setHoverScrollKey] = useState<string | null>(null);
  const [widths, setWidths] = useState<Record<string, number>>(() => {
    const init: Record<string, number> = {};
    for (const c of columns) if (c.width) init[c.key] = c.width;
    return init;
  });
  const resizing = useRef<{ key: string; startX: number; startWidth: number } | null>(null);
  // Um arrasto de redimensionamento começa no puxador (dentro do <th>) e costuma terminar
  // com o mouse ainda sobre o mesmo cabeçalho — o navegador então dispara um "click" no
  // próprio <th>, que ordenaria a tabela sem querer. Essa marca faz o clique seguinte ao
  // redimensionamento ser ignorado pela ordenação.
  const skipNextSort = useRef(false);

  const sorted = useMemo(() => {
    const col = columns.find((c) => c.key === sortKey);
    let base = rows;
    if (col?.sortValue) {
      const withVals = rows.map((r) => ({ r, v: col.sortValue!(r) }));
      withVals.sort((a, b) => {
        if (typeof a.v === "number" && typeof b.v === "number") return a.v - b.v;
        return String(a.v).localeCompare(String(b.v));
      });
      if (sortDir === "desc") withVals.reverse();
      base = withVals.map((w) => w.r);
    }
    if (!pin) return base;
    // Fixadas vão pro topo ordenadas pela prioridade (maior primeiro); o resto
    // mantém a ordenação calculada acima, como se as fixadas nem existissem.
    const pinned: { r: T; p: number }[] = [];
    const rest: T[] = [];
    for (const r of base) {
      const p = pin(r);
      if (p === null || p === undefined) rest.push(r);
      else pinned.push({ r, p });
    }
    pinned.sort((a, b) => b.p - a.p);
    return [...pinned.map((x) => x.r), ...rest];
  }, [rows, columns, sortKey, sortDir, pin]);

  function handleSort(key: string) {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("desc");
    }
  }

  function startResize(e: React.MouseEvent, key: string, currentWidth: number) {
    e.preventDefault();
    e.stopPropagation();
    skipNextSort.current = true;
    resizing.current = { key, startX: e.clientX, startWidth: currentWidth };
    const onMove = (ev: MouseEvent) => {
      if (!resizing.current) return;
      const delta = ev.clientX - resizing.current.startX;
      const next = Math.max(60, resizing.current.startWidth + delta);
      setWidths((w) => ({ ...w, [resizing.current!.key]: next }));
    };
    const onUp = () => {
      resizing.current = null;
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseup", onUp);
      // O "click" do navegador vem logo depois do "mouseup"; só limpamos a marca no
      // próximo tick, pra ela valer pra esse clique e não sobrar pro clique seguinte
      // (que aí sim é uma ordenação legítima do usuário).
      setTimeout(() => {
        skipNextSort.current = false;
      }, 0);
    };
    document.addEventListener("mousemove", onMove);
    document.addEventListener("mouseup", onUp);
  }

  // Sai da rolagem só quando o mouse deixa de verdade a coluna (puxador + célula) — do
  // contrário, mover o cursor do puxador (no cabeçalho) até uma célula abaixo dispararia um
  // "leave" no meio do caminho e desligaria a rolagem antes de o cursor chegar lá.
  function armScroll(key: string) {
    setHoverScrollKey(key);
  }
  function maybeLeaveScroll(e: React.MouseEvent, key: string) {
    const related = e.relatedTarget as HTMLElement | null;
    if (related && related.closest(`[data-scroll-col="${key}"]`)) return;
    setHoverScrollKey((k) => (k === key ? null : k));
  }

  if (!rows.length) {
    return <p className="px-4 py-6 text-sm text-muted">{emptyMessage}</p>;
  }

  return (
    <div className="overflow-auto rounded-md border border-border">
      <table className="w-full border-collapse text-sm" style={{ tableLayout: "fixed" }}>
        <thead>
          <tr className="bg-panel-2 text-left">
            {columns.map((c) => {
              const w = widths[c.key];
              return (
                <th
                  key={c.key}
                  onClick={() => {
                    if (skipNextSort.current) return;
                    if (c.sortValue) handleSort(c.key);
                  }}
                  style={w ? { width: w } : undefined}
                  className={`group relative select-none whitespace-nowrap border-b border-border px-3 py-2 font-medium text-muted ${
                    c.sortValue ? "cursor-pointer hover:text-fg" : ""
                  } ${c.align === "right" ? "text-right" : "text-left"}`}
                >
                  {c.header}
                  {sortKey === c.key && <span className="ml-1 text-accent">{sortDir === "asc" ? "▲" : "▼"}</span>}
                  {c.scrollableOnHover && (
                    <span
                      data-scroll-col={c.key}
                      onClick={(e) => e.stopPropagation()}
                      onMouseEnter={() => armScroll(c.key)}
                      onMouseLeave={(e) => maybeLeaveScroll(e, c.key)}
                      title="Passe o mouse aqui pra rolar esta coluna pro lado"
                      className="absolute left-0.5 top-0.5 flex h-3.5 w-3.5 cursor-ew-resize items-center justify-center rounded-sm text-muted opacity-0 hover:bg-accent/15 hover:text-accent group-hover:opacity-100"
                    >
                      <MoveHorizontal size={11} />
                    </span>
                  )}
                  <span
                    // Parte da largura real da coluna (não de um valor fixo): coluna sem `width`
                    // definida não "pula" no primeiro arrasto.
                    onMouseDown={(e) => startResize(e, c.key, w ?? (e.currentTarget.parentElement?.offsetWidth || 140))}
                    onClick={(e) => e.stopPropagation()}
                    onDoubleClick={(e) => e.stopPropagation()}
                    title="Arraste pra ajustar a largura da coluna"
                    className="absolute right-0 top-0 h-full w-1.5 cursor-col-resize hover:bg-accent/40"
                  />
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {sorted.map((row, idx) => (
            <tr
              key={rowKey(row, idx)}
              onClick={() => onRowClick?.(row)}
              className={`border-b border-border/60 transition-colors last:border-0 hover:bg-panel-2/60 ${
                onRowClick ? "cursor-pointer" : ""
              } ${rowClassName?.(row) ?? ""}`}
            >
              {columns.map((c) => {
                const scrolling = c.scrollableOnHover && hoverScrollKey === c.key;
                return (
                <td
                  key={c.key}
                  data-scroll-col={c.scrollableOnHover ? c.key : undefined}
                  onMouseEnter={c.scrollableOnHover ? () => armScroll(c.key) : undefined}
                  onMouseLeave={c.scrollableOnHover ? (e) => maybeLeaveScroll(e, c.key) : undefined}
                  style={widths[c.key] ? { width: widths[c.key] } : undefined}
                  className={`whitespace-nowrap px-3 py-1.5 ${
                    scrolling ? "dt-scroll-cell overflow-x-auto" : "overflow-hidden text-ellipsis"
                  } ${c.mono ? "font-mono text-[13px]" : ""} ${c.align === "right" ? "text-right tabular-nums" : "text-left"}`}
                >
                  {c.render(row)}
                </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

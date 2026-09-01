"use client";

import { useMemo, useRef, useState } from "react";

export interface Column<T> {
  key: string;
  header: string;
  align?: "left" | "right";
  mono?: boolean;
  width?: number;
  sortValue?: (row: T) => number | string;
  render: (row: T) => React.ReactNode;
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
}: DataTableProps<T>) {
  const [sortKey, setSortKey] = useState<string | undefined>(defaultSortKey);
  const [sortDir, setSortDir] = useState<"asc" | "desc">(defaultSortDir);
  const [widths, setWidths] = useState<Record<string, number>>(() => {
    const init: Record<string, number> = {};
    for (const c of columns) if (c.width) init[c.key] = c.width;
    return init;
  });
  const resizing = useRef<{ key: string; startX: number; startWidth: number } | null>(null);

  const sorted = useMemo(() => {
    const col = columns.find((c) => c.key === sortKey);
    if (!col?.sortValue) return rows;
    const withVals = rows.map((r) => ({ r, v: col.sortValue!(r) }));
    withVals.sort((a, b) => {
      if (typeof a.v === "number" && typeof b.v === "number") return a.v - b.v;
      return String(a.v).localeCompare(String(b.v));
    });
    if (sortDir === "desc") withVals.reverse();
    return withVals.map((w) => w.r);
  }, [rows, columns, sortKey, sortDir]);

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
    };
    document.addEventListener("mousemove", onMove);
    document.addEventListener("mouseup", onUp);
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
                  onClick={() => c.sortValue && handleSort(c.key)}
                  style={w ? { width: w } : undefined}
                  className={`relative select-none whitespace-nowrap border-b border-border px-3 py-2 font-medium text-muted ${
                    c.sortValue ? "cursor-pointer hover:text-fg" : ""
                  } ${c.align === "right" ? "text-right" : "text-left"}`}
                >
                  {c.header}
                  {sortKey === c.key && <span className="ml-1 text-accent">{sortDir === "asc" ? "▲" : "▼"}</span>}
                  <span
                    onMouseDown={(e) => startResize(e, c.key, w ?? 140)}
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
              {columns.map((c) => (
                <td
                  key={c.key}
                  style={widths[c.key] ? { width: widths[c.key] } : undefined}
                  className={`overflow-hidden text-ellipsis whitespace-nowrap px-3 py-1.5 ${
                    c.mono ? "font-mono text-[13px]" : ""
                  } ${c.align === "right" ? "text-right tabular-nums" : "text-left"}`}
                >
                  {c.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

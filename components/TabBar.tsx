"use client";

import type { LucideIcon } from "lucide-react";
import type { TabKey } from "@/lib/types";

export interface TabDef {
  key: TabKey;
  label: string;
  icon: LucideIcon;
  count?: number;
  alert?: boolean;
}

export default function TabBar({
  tabs,
  active,
  onChange,
}: {
  tabs: TabDef[];
  active: TabKey;
  onChange: (k: TabKey) => void;
}) {
  return (
    <div className="m-4 mb-0 flex gap-0.5 rounded-lg bg-panel-2 p-1">
      {tabs.map((t) => (
        <button
          key={t.key}
          onClick={() => onChange(t.key)}
          className={`flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-2 py-1.5 text-[13px] font-semibold transition-colors ${
            active === t.key ? "bg-accent text-white" : "text-muted hover:text-fg"
          }`}
        >
          <t.icon size={14} />
          {t.label}
          {typeof t.count === "number" && (
            <span
              className={`rounded px-1.5 text-xs font-normal ${
                active === t.key
                  ? "bg-white/20 text-white"
                  : t.alert && t.count > 0
                    ? "bg-critical/20 text-critical"
                    : "bg-bg text-muted"
              }`}
            >
              {t.count}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

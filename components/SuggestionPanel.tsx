import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

export interface SuggestionItem {
  icon: LucideIcon;
  text: ReactNode;
}

export default function SuggestionPanel({
  title,
  titleColor,
  bg,
  border,
  items,
}: {
  title: ReactNode;
  titleColor?: string;
  bg?: string;
  border?: string;
  items: SuggestionItem[];
}) {
  return (
    <div
      className="mb-5 rounded-lg border p-4"
      style={{
        background: bg ?? "rgba(79,142,247,.07)",
        borderColor: border ?? "rgba(79,142,247,.2)",
      }}
    >
      <h4 className="mb-2.5 flex items-center gap-1.5 text-[13px] font-semibold" style={{ color: titleColor ?? "var(--color-accent)" }}>
        {title}
      </h4>
      <div className="flex flex-col gap-2">
        {items.map((it, i) => (
          <div key={i} className="flex gap-2.5 text-[12px] leading-relaxed">
            <it.icon size={15} className="mt-px shrink-0" />
            <span className="text-muted [&_strong]:text-fg [&_code]:rounded [&_code]:bg-bg [&_code]:px-1 [&_code]:py-px [&_code]:font-mono [&_code]:text-[11px]">
              {it.text}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

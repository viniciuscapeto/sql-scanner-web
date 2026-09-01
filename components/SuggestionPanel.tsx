import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

/** Urgência da dica: pinta o ícone e o rótulo em negrito que abre o texto. */
export type SuggestionTone = "critical" | "warn" | "info";

export interface SuggestionItem {
  icon: LucideIcon;
  text: ReactNode;
  /** Sem `tone`, a dica fica neutra (`info`) — mesmo visual de antes. */
  tone?: SuggestionTone;
}

// Só o primeiro <strong> do texto (o rótulo) muda de cor; os negritos no meio da frase
// seguem em `text-fg`. `:first-of-type` tem especificidade maior que o `[&_strong]` do
// span, então vence independente da ordem das classes.
const TONE: Record<SuggestionTone, { icon: string; label: string }> = {
  critical: { icon: "text-critical", label: "[&_strong:first-of-type]:text-critical" },
  warn: { icon: "text-warn", label: "[&_strong:first-of-type]:text-warn" },
  info: { icon: "", label: "" },
};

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
        // Derivado do token: o banner acompanha o acento do tema sem hex fixo aqui.
        background: bg ?? "color-mix(in oklab, var(--color-accent) 7%, transparent)",
        borderColor: border ?? "color-mix(in oklab, var(--color-accent) 25%, transparent)",
      }}
    >
      <h4
        className="mb-2.5 flex items-center gap-1.5 font-display text-sm font-bold uppercase tracking-wide"
        style={{ color: titleColor ?? "var(--color-accent)" }}
      >
        {title}
      </h4>
      <div className="flex flex-col gap-2">
        {items.map((it, i) => {
          const tone = TONE[it.tone ?? "info"];
          return (
            <div key={i} className="flex gap-2.5 text-[12px] leading-relaxed">
              <it.icon size={15} className={`mt-px shrink-0 ${tone.icon}`} />
              <span
                className={`text-muted [&_strong]:text-fg [&_code]:rounded [&_code]:bg-bg [&_code]:px-1 [&_code]:py-px [&_code]:font-mono [&_code]:text-[11px] ${tone.label}`}
              >
                {it.text}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

import type { Severity } from "@/lib/rules";

export type BadgeColor = "red" | "warn" | "ok" | "blue";

export function severityColor(s: Severity | "neutral"): BadgeColor {
  if (s === "critical") return "red";
  if (s === "neutral") return "blue";
  return s;
}

const COLOR_CLASS: Record<BadgeColor, string> = {
  red: "bg-critical/15 text-critical",
  warn: "bg-warn/15 text-warn",
  ok: "bg-ok/15 text-ok",
  blue: "bg-accent/15 text-accent",
};

export default function Badge({
  color,
  small,
  children,
}: {
  color: BadgeColor;
  small?: boolean;
  children: React.ReactNode;
}) {
  return (
    <span
      className={`inline-block whitespace-nowrap rounded-full font-semibold ${
        small ? "px-1.5 py-px text-[9px]" : "px-2 py-0.5 text-[11px]"
      } ${COLOR_CLASS[color]}`}
    >
      {children}
    </span>
  );
}

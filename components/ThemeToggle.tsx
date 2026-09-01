"use client";

import { Sun, Moon } from "lucide-react";
import type { Theme } from "@/hooks/useTheme";

export default function ThemeToggle({ theme, onToggle }: { theme: Theme; onToggle: () => void }) {
  return (
    <button
      onClick={onToggle}
      title={theme === "dark" ? "Mudar para tema claro" : "Mudar para tema escuro"}
      aria-label={theme === "dark" ? "Mudar para tema claro" : "Mudar para tema escuro"}
      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border text-fg hover:bg-panel-2 active:scale-90"
    >
      {theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
    </button>
  );
}

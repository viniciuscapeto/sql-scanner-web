"use client";

import { Plug } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { TabKey } from "@/lib/types";

export interface TabDef {
  key: TabKey;
  label: string;
  icon: LucideIcon;
  count?: number;
  alert?: boolean;
}

// Rótulos curtos pra caber nos 64px da lombada — o nome completo (TabDef.label) continua
// disponível pro title/aria-label de cada botão.
const SHORT_LABEL: Record<TabKey, string> = {
  overview: "Geral",
  slow: "Queries Lentas",
  missing: "Índices Ausentes",
  unused: "Índices Não Usados",
  space: "Espaço",
  conns: "Conexões",
  live: "Ao vivo",
  integrity: "Integridade",
  backups: "Backups",
  history: "Histórico",
  chat: "Pergunte",
};

/**
 * Navegação vertical em forma de lombada — substitui a antiga fileira de abas horizontais.
 * O primeiro item não é uma aba: é o botão que abre/fecha o painel de conexão (Sidebar),
 * que antes só existia como um ícone discreto no cabeçalho.
 */
export default function Spine({
  tabs,
  active,
  onChange,
  connectionOpen,
  onToggleConnection,
}: {
  tabs: TabDef[];
  active: TabKey;
  onChange: (k: TabKey) => void;
  connectionOpen: boolean;
  onToggleConnection: () => void;
}) {
  return (
    <nav className="flex w-16 shrink-0 flex-col overflow-y-auto border-r border-border bg-panel">
      <button
        onClick={onToggleConnection}
        title="Conexão — servidor, usuário e senha"
        aria-label="Conexão — servidor, usuário e senha"
        aria-expanded={connectionOpen}
        className={`flex flex-col items-center gap-1 border-b border-l-4 border-border py-3 text-[9px] font-medium leading-tight active:scale-95 ${
          connectionOpen ? "border-l-accent bg-panel-2 text-accent" : "border-l-transparent text-muted hover:text-fg"
        }`}
      >
        <Plug size={18} />
        Conexão
      </button>

      {tabs.map((t) => {
        const isActive = t.key === active;
        const showAlert = t.alert && typeof t.count === "number" && t.count > 0;
        return (
          <button
            key={t.key}
            onClick={() => onChange(t.key)}
            title={t.label}
            aria-label={t.label}
            aria-current={isActive ? "page" : undefined}
            className={`relative flex flex-col items-center gap-1 border-b border-l-4 border-border py-3 text-center text-[9px] font-medium leading-tight ${
              isActive ? "border-l-accent bg-panel-2 text-accent" : "border-l-transparent text-muted hover:text-fg"
            }`}
          >
            <span className="relative">
              <t.icon size={18} />
              {showAlert && (
                <span className="absolute -right-1.5 -top-1.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-critical px-0.5 text-[8px] font-bold text-white">
                  {t.count! > 99 ? "99+" : t.count}
                </span>
              )}
            </span>
            <span className="px-0.5">{SHORT_LABEL[t.key]}</span>
          </button>
        );
      })}
    </nav>
  );
}

"use client";

import { Loader2 } from "lucide-react";
import type { ConnFormValues } from "@/lib/types";

interface SidebarProps {
  conn: ConnFormValues;
  onConnChange: (patch: Partial<ConnFormValues>) => void;
  databases: string[];
  selectedDbs: Set<string>;
  onToggleDb: (db: string) => void;
  onToggleAll: (checked: boolean) => void;
  onConnect: () => void;
  onScan: () => void;
  onExport: () => void;
  connecting: boolean;
  scanning: boolean;
  hasResult: boolean;
  collapsed: boolean;
}

export default function Sidebar({
  conn,
  onConnChange,
  databases,
  selectedDbs,
  onToggleDb,
  onToggleAll,
  onConnect,
  onScan,
  onExport,
  connecting,
  scanning,
  hasResult,
  collapsed,
}: SidebarProps) {
  const allSelected = databases.length > 0 && selectedDbs.size === databases.length;

  return (
    // Abaixo de `lg` (celular/tablet) é uma gaveta: posição absoluta, desliza por cima do
    // conteúdo com `translate-x`, sem empurrar nada — a página não tem largura própria pra
    // dividir com uma barra de 18rem. De `lg` pra cima volta a ser o comportamento antigo,
    // ocupando espaço de verdade e animando a largura. O `inert` na recolhida tira os campos
    // do foco e do leitor de tela nos dois casos.
    <aside
      inert={collapsed}
      className={`absolute inset-y-0 left-0 z-30 w-72 shrink-0 overflow-hidden border-r border-border bg-panel transition-transform duration-200 ease-out lg:static lg:inset-auto lg:z-auto lg:transition-[width] ${
        collapsed ? "-translate-x-full lg:w-0 lg:translate-x-0 lg:border-r-0" : "translate-x-0 lg:w-72"
      }`}
    >
      <div className="flex h-full w-72 flex-col gap-5 overflow-y-auto p-4">
        <section className="flex flex-col gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">Conexão</h2>

          <label className="text-xs text-muted">Servidor / Instância</label>
          <input
            type="text"
            value={conn.server}
            onChange={(e) => onConnChange({ server: e.target.value })}
            placeholder="Ex: localhost ou IP\Instancia,Porta"
            className="rounded-md border border-border bg-bg px-2.5 py-1.5 font-mono text-[13px] text-fg outline-none focus:border-accent"
          />

          <div className="flex flex-col gap-1.5">
            <label className="text-xs text-muted">Autenticação</label>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => onConnChange({ authMode: "sql" })}
                aria-pressed={conn.authMode === "sql"}
                className={`rounded-md border px-2 py-1.5 text-xs font-medium ${
                  conn.authMode === "sql"
                    ? "border-accent bg-accent/10 text-accent"
                    : "border-border text-muted hover:text-fg"
                }`}
              >
                SQL Server
              </button>
              <button
                type="button"
                onClick={() => onConnChange({ authMode: "windows" })}
                aria-pressed={conn.authMode === "windows"}
                title="Usa o usuário do Windows já logado nesta máquina — sem digitar senha aqui"
                className={`rounded-md border px-2 py-1.5 text-xs font-medium ${
                  conn.authMode === "windows"
                    ? "border-accent bg-accent/10 text-accent"
                    : "border-border text-muted hover:text-fg"
                }`}
              >
                Windows
              </button>
            </div>
          </div>

          {conn.authMode === "windows" ? (
            <p className="rounded-md border border-border bg-bg px-2.5 py-2 text-xs text-muted">
              Vai conectar com o usuário do Windows logado neste computador (autenticação integrada) — sem usuário ou
              senha do SQL Server.
            </p>
          ) : (
            <div className="flex flex-col gap-2">
              <label className="text-xs text-muted">Usuário</label>
              <input
                type="text"
                value={conn.user}
                onChange={(e) => onConnChange({ user: e.target.value })}
                placeholder="sa"
                className="rounded-md border border-border bg-bg px-2.5 py-1.5 text-sm text-fg outline-none focus:border-accent"
              />
              <label className="text-xs text-muted">Senha</label>
              <input
                type="password"
                value={conn.password}
                onChange={(e) => onConnChange({ password: e.target.value })}
                className="rounded-md border border-border bg-bg px-2.5 py-1.5 text-sm text-fg outline-none focus:border-accent"
              />
            </div>
          )}

          <button
            onClick={onConnect}
            disabled={connecting || !conn.server}
            className="mt-1 rounded-md bg-accent px-3 py-2 text-sm font-semibold text-white shadow-sm hover:opacity-90 active:scale-[.98] disabled:cursor-not-allowed disabled:opacity-40"
          >
            {connecting ? "Conectando…" : "Conectar & listar bancos"}
          </button>
        </section>

        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">Bancos de dados</h2>
            {databases.length > 0 && (
              <label className="flex cursor-pointer items-center gap-1.5 text-xs text-muted">
                <input
                  type="checkbox"
                  checked={allSelected}
                  onChange={(e) => onToggleAll(e.target.checked)}
                  className="accent-accent"
                />
                Todos
              </label>
            )}
          </div>

          <div className="flex max-h-56 flex-col gap-1 overflow-y-auto rounded-md border border-border bg-bg p-2">
            {databases.length === 0 ? (
              <span className="px-1 py-2 text-xs text-muted">Conecte para listar os bancos</span>
            ) : (
              databases.map((db) => (
                <label
                  key={db}
                  className="flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 text-sm transition-colors hover:bg-panel-2"
                >
                  <input
                    type="checkbox"
                    checked={selectedDbs.has(db)}
                    onChange={() => onToggleDb(db)}
                    className="accent-accent"
                  />
                  <span className="truncate font-mono text-[13px]">{db}</span>
                </label>
              ))
            )}
          </div>

          <button
            onClick={onScan}
            disabled={scanning || databases.length === 0}
            className="mt-1 flex items-center justify-center gap-2 rounded-md bg-accent px-3 py-2 text-sm font-semibold text-white shadow-sm hover:opacity-90 active:scale-[.98] disabled:cursor-not-allowed disabled:opacity-40"
          >
            {scanning && <Loader2 size={15} className="animate-spin" />}
            {scanning ? "Varrendo…" : "Iniciar varredura"}
          </button>
          <button
            onClick={onExport}
            disabled={!hasResult}
            className="rounded-md border border-border px-3 py-2 text-sm font-medium text-fg hover:bg-panel-2 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Exportar JSON
          </button>
        </section>
      </div>
    </aside>
  );
}

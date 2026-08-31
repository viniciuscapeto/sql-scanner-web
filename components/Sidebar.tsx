"use client";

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
}: SidebarProps) {
  const allSelected = databases.length > 0 && selectedDbs.size === databases.length;

  return (
    <aside className="flex w-72 shrink-0 flex-col gap-5 overflow-y-auto border-r border-border bg-panel p-4">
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

        <button
          onClick={onConnect}
          disabled={connecting || !conn.server}
          className="mt-1 rounded-md bg-gradient-to-br from-accent to-accent2 px-3 py-2 text-sm font-semibold text-white shadow-sm hover:opacity-90 active:scale-[.98] disabled:cursor-not-allowed disabled:opacity-40"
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
              <label key={db} className="flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 text-sm hover:bg-panel-2">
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
          className="mt-1 rounded-md bg-gradient-to-br from-accent to-accent2 px-3 py-2 text-sm font-semibold text-white shadow-sm hover:opacity-90 active:scale-[.98] disabled:cursor-not-allowed disabled:opacity-40"
        >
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
    </aside>
  );
}

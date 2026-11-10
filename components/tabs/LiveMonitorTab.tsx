"use client";

import { useState } from "react";
import type { ReactNode } from "react";
import { Zap, XCircle, AlertTriangle, AlertCircle, Clock, CheckCircle2, Play, Square, Search } from "lucide-react";
import DataTable, { type Column } from "@/components/DataTable";
import Badge from "@/components/Badge";
import CodeSnip from "@/components/CodeSnip";
import { useLiveMonitor } from "@/hooks/useLiveMonitor";
import type { ConnFormValues, LiveSession } from "@/lib/types";
import { RULES, isBlocked } from "@/lib/rules";

export default function LiveMonitorTab({
  conn,
  onShowQuery,
}: {
  conn: ConnFormValues;
  onShowQuery: (title: ReactNode, text: string) => void;
}) {
  const [running, setRunning] = useState(false);
  const { sessions, blockedCount, headBlockers, error } = useLiveMonitor(conn, running);
  const blocked = sessions.filter(isBlocked);
  const isHead = (id: number) => headBlockers.includes(id);

  const columns: Column<LiveSession>[] = [
    {
      key: "session_id",
      header: "Session ID",
      align: "right",
      sortValue: (r) => r.session_id,
      render: (r) => (
        <span className="inline-flex items-center gap-1" title={isHead(r.session_id) ? "Bloqueador-raiz" : undefined}>
          {isHead(r.session_id) && <AlertTriangle size={11} className="text-warn" />}
          <Badge color={isBlocked(r) ? "red" : isHead(r.session_id) ? "warn" : "blue"}>{r.session_id}</Badge>
        </span>
      ),
    },
    { key: "database_name", header: "Banco", sortValue: (r) => r.database_name, render: (r) => r.database_name },
    { key: "status", header: "Status", sortValue: (r) => r.status, render: (r) => r.status },
    { key: "login_name", header: "Login", sortValue: (r) => r.login_name, render: (r) => r.login_name },
    { key: "host_name", header: "Host", sortValue: (r) => r.host_name, render: (r) => r.host_name },
    {
      key: "elapsed_sec",
      header: "Elapsed (s)",
      align: "right",
      mono: true,
      sortValue: (r) => r.elapsed_sec,
      render: (r) => r.elapsed_sec.toLocaleString("pt-BR"),
    },
    {
      key: "wait_type",
      header: "Wait Type",
      sortValue: (r) => r.wait_type,
      render: (r) => (r.wait_type ? <Badge color="warn">{r.wait_type}</Badge> : <span className="text-muted">-</span>),
    },
    {
      key: "wait_sec",
      header: "Wait (s)",
      align: "right",
      mono: true,
      sortValue: (r) => r.wait_sec,
      render: (r) => (r.wait_sec > 0 ? r.wait_sec.toLocaleString("pt-BR") : "-"),
    },
    {
      key: "blocker",
      header: "Bloqueado por",
      align: "right",
      sortValue: (r) => r.blocking_session_id,
      render: (r) =>
        isBlocked(r) ? <Badge color="red">{r.blocking_session_id}</Badge> : <span className="text-muted">-</span>,
    },
    {
      key: "current_query",
      header: "Query",
      width: 320,
      sortValue: (r) => r.current_query,
      render: (r) => (
        <CodeSnip
          text={r.current_query}
          onClick={(e) => {
            e.stopPropagation();
            if (!r.current_query) return;
            onShowQuery(
              <>
                <Search size={15} /> SPID {r.session_id}
                {isBlocked(r) ? ` (bloqueado por ${r.blocking_session_id})` : ""}
              </>,
              isBlocked(r) ? `${r.current_query}\n\n-- query do bloqueador --\n${r.blocker_query}` : r.current_query
            );
          }}
        />
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="mb-1 flex items-center gap-2">
            <Zap size={16} />
            <span className="font-display text-lg font-bold uppercase tracking-wide">Monitor Ao Vivo</span>
            <span className={`text-xs font-normal ${running ? "text-ok" : "text-muted"}`}>
              ● {running ? "ao vivo" : "parado"}
            </span>
          </div>
          <p className="text-xs text-muted">
            Atualiza a cada {RULES.live.pollMs / 1000}s e destaca bloqueios em tempo real — não depende da varredura
          </p>
        </div>
        <button
          onClick={() => setRunning((r) => !r)}
          className={`flex items-center gap-1.5 rounded-md px-4 py-2 text-sm font-semibold ${
            running ? "border border-border bg-panel-2 text-fg" : "bg-accent text-white"
          }`}
        >
          {running ? (
            <>
              <Square size={14} /> Parar
            </>
          ) : (
            <>
              <Play size={14} /> Iniciar
            </>
          )}
        </button>
      </div>

      {error && (
        <div className="flex items-center gap-1.5 rounded-lg border border-critical/30 bg-critical/10 px-4 py-2 text-sm text-critical">
          <XCircle size={15} /> {error}
        </div>
      )}

      {running && blockedCount > 0 && (
        <div className="flex items-center gap-1.5 rounded-lg border border-critical/30 bg-critical/10 px-4 py-3 text-sm text-critical">
          <AlertTriangle size={15} /> <strong>{blockedCount} sessão(ões) bloqueada(s) detectada(s) agora!</strong>
        </div>
      )}

      {running && (
        <div className="grid grid-cols-3 gap-4">
          <div className="rounded-[var(--radius-card)] border border-border bg-panel-2 p-4">
            <div className="font-display text-2xl font-bold tabular-nums text-accent">{sessions.length}</div>
            <div className="mt-1 text-[11px] uppercase tracking-wide text-muted">Sessões de usuário</div>
          </div>
          <div className="rounded-[var(--radius-card)] border border-border bg-panel-2 p-4">
            <div className="font-display text-2xl font-bold tabular-nums text-critical">{blockedCount}</div>
            <div className="mt-1 text-[11px] uppercase tracking-wide text-muted">Bloqueadas agora</div>
          </div>
          <div className="rounded-[var(--radius-card)] border border-border bg-panel-2 p-4">
            <div className="font-display text-2xl font-bold tabular-nums text-warn">{headBlockers.length}</div>
            <div className="mt-1 text-[11px] uppercase tracking-wide text-muted">Bloqueadores-raiz</div>
          </div>
        </div>
      )}

      {running && (
        <div>
          {blocked.length > 0 ? (
            <>
              <div className="mb-2 flex items-center gap-1.5 font-display text-lg font-bold uppercase tracking-wide text-critical">
                <AlertCircle size={16} /> Bloqueios ativos
              </div>
              <div className="flex flex-col gap-2.5">
                {blocked.map((s) => (
                  <div key={s.session_id} className="rounded-lg border border-critical/25 bg-critical/[.07] p-4 text-[13px]">
                    <div className="mb-2 flex flex-wrap gap-6">
                      <span className="inline-flex items-center gap-1">
                        <AlertCircle size={13} /> <strong>Bloqueada:</strong> Session <Badge color="red">{s.session_id}</Badge> —{" "}
                        {s.login_name} @ {s.host_name} ({s.database_name})
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock size={13} /> Esperando: <strong>{s.wait_sec}s</strong>{" "}
                        {s.wait_type && (
                          <>
                            — Wait: <Badge color="warn">{s.wait_type}</Badge>
                          </>
                        )}
                      </span>
                    </div>
                    <div className="mb-1.5 text-xs text-muted">Query bloqueada:</div>
                    <CodeSnip
                      text={s.current_query}
                      onClick={() =>
                        onShowQuery(
                          <>
                            <Search size={15} /> SPID {s.session_id} — query bloqueada
                          </>,
                          s.current_query
                        )
                      }
                    />
                    <div className="mt-2.5 border-t border-critical/20 pt-2.5">
                      <span className="inline-flex items-center gap-1">
                        <AlertTriangle size={13} /> <strong>Bloqueador:</strong> Session{" "}
                        <Badge color="warn">{s.blocking_session_id}</Badge> — {s.blocker_login || "?"} @{" "}
                        {s.blocker_host || "?"} ({s.blocker_database || "?"})
                        {isHead(s.blocking_session_id) && <strong className="ml-1 text-warn">· bloqueador-raiz</strong>}
                      </span>
                    </div>
                    {s.blocker_idle && (
                      <div className="mt-1.5 text-xs text-warn">
                        O bloqueador está ocioso (sem comando em execução) — provavelmente uma transação aberta que não
                        recebeu COMMIT/ROLLBACK. A query abaixo é o último comando que ele enviou.
                      </div>
                    )}
                    {s.blocker_query && (
                      <>
                        <div className="mb-1.5 mt-1.5 text-xs text-muted">
                          {s.blocker_idle ? "Último comando do bloqueador:" : "Query do bloqueador:"}
                        </div>
                        <CodeSnip
                          text={s.blocker_query}
                          onClick={() =>
                            onShowQuery(
                              <>
                                <Search size={15} /> SPID {s.blocking_session_id} — query do bloqueador
                              </>,
                              s.blocker_query
                            )
                          }
                        />
                      </>
                    )}
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className="flex items-center gap-1.5 rounded-lg border border-ok/20 bg-ok/[.07] px-4 py-3 text-sm text-ok">
              <CheckCircle2 size={15} /> Nenhum bloqueio detectado neste momento
            </div>
          )}
        </div>
      )}

      <div>
        <div className="mb-2 font-display text-lg font-bold uppercase tracking-wide">Todas as sessões de usuário</div>
        {!running ? (
          <p className="flex items-center gap-1 text-sm text-muted">
            Clique em <Play size={13} className="inline" /> Iniciar para começar o monitoramento.
          </p>
        ) : (
          <DataTable
            columns={columns}
            rows={sessions}
            rowKey={(r, i) => `${r.session_id}-${i}`}
            defaultSortKey="elapsed_sec"
            emptyMessage="Nenhuma sessão de usuário ativa no momento."
            rowClassName={(r) => (isBlocked(r) ? "bg-critical/10" : "")}
          />
        )}
      </div>
    </div>
  );
}

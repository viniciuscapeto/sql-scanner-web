"use client";

import { useMemo, type ReactNode } from "react";
import { AlertTriangle, Search } from "lucide-react";
import DataTable, { type Column } from "@/components/DataTable";
import Badge from "@/components/Badge";
import CodeSnip from "@/components/CodeSnip";
import type { ConnectionRow } from "@/lib/types";

export default function ConnectionsTab({
  rows,
  onShowQuery,
}: {
  rows: ConnectionRow[];
  onShowQuery: (title: ReactNode, text: string) => void;
}) {
  const blockedCount = rows.filter((r) => r.blocking_session_id > 0).length;

  // Sessões da própria varredura, indexadas por session_id — permite achar quem
  // é o bloqueador (host/login/query) sem precisar rolar a tabela procurando a
  // linha dele; ele pode nem aparecer como "bloqueado" e ficar em qualquer lugar.
  const bySession = useMemo(() => {
    const map = new Map<number, ConnectionRow>();
    for (const r of rows) map.set(r.session_id, r);
    return map;
  }, [rows]);

  const columns: Column<ConnectionRow>[] = [
    {
      key: "session_id",
      header: "Session ID",
      align: "right",
      sortValue: (r) => r.session_id,
      render: (r) => <Badge color={r.blocking_session_id > 0 ? "red" : "blue"}>{r.session_id}</Badge>,
    },
    {
      key: "database_name",
      header: "Banco",
      sortValue: (r) => r.database_name,
      render: (r) => <Badge color="blue">{r.database_name}</Badge>,
    },
    { key: "status", header: "Status", sortValue: (r) => r.status, render: (r) => r.status },
    { key: "login_name", header: "Login", sortValue: (r) => r.login_name, render: (r) => r.login_name },
    { key: "host_name", header: "Host", sortValue: (r) => r.host_name, render: (r) => r.host_name },
    {
      key: "program_name",
      header: "App",
      sortValue: (r) => r.program_name,
      scrollableOnHover: true,
      render: (r) => r.program_name,
    },
    {
      key: "cpu_time",
      header: "CPU (ms)",
      align: "right",
      mono: true,
      sortValue: (r) => r.cpu_time,
      render: (r) => r.cpu_time.toLocaleString("pt-BR"),
    },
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
      key: "blocking_session_id",
      header: "Bloqueado por",
      width: 190,
      sortValue: (r) => r.blocking_session_id,
      render: (r) => {
        if (r.blocking_session_id <= 0) return <span className="text-muted">-</span>;
        const blocker = bySession.get(r.blocking_session_id);
        return (
          <button
            onClick={(e) => {
              e.stopPropagation();
              if (!blocker?.current_query) return;
              onShowQuery(
                <>
                  <Search size={15} /> SPID {r.blocking_session_id} — query do bloqueador
                </>,
                blocker.current_query
              );
            }}
            disabled={!blocker?.current_query}
            title={
              blocker
                ? `${blocker.login_name || "?"} @ ${blocker.host_name || "?"} (${blocker.database_name || "?"})${
                    blocker.current_query ? " — clique para ver a query" : ""
                  }`
                : "Sessão bloqueadora não aparece nesta varredura (pode ter terminado ou ser um processo de sistema)"
            }
            className={`inline-flex items-center gap-1.5 ${blocker?.current_query ? "cursor-pointer hover:underline" : "cursor-default"}`}
          >
            <Badge color="red">{r.blocking_session_id}</Badge>
            {blocker ? (
              <span className="truncate text-[11px] text-muted">
                {blocker.login_name || "?"}@{blocker.host_name || "?"}
              </span>
            ) : (
              <span className="truncate text-[11px] text-muted">não encontrada</span>
            )}
          </button>
        );
      },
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
            r.current_query &&
              onShowQuery(
                <>
                  <Search size={15} /> SPID {r.session_id} — query atual
                </>,
                r.current_query
              );
          }}
        />
      ),
    },
  ];

  return (
    <div>
      <div className="mb-3.5 flex items-center gap-2">
        <span className="font-display text-lg font-bold uppercase tracking-wide">Sessões ativas</span>{" "}
        <span className="text-[11px] font-normal text-muted">
          {blockedCount > 0 ? (
            <span className="inline-flex items-center gap-1 text-critical">
              <AlertTriangle size={12} /> {blockedCount} sessão(ões) bloqueada(s)
            </span>
          ) : (
            "Nenhum bloqueio detectado"
          )}{" "}
          — clique nas colunas para ordenar
        </span>
      </div>
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(r, i) => `${r.session_id}-${i}`}
        // "Bloqueado por" primeiro: sessões travadas (valor > 0) sobem pro topo assim que a
        // varredura carrega, sem precisar clicar em nada pra achar quem está bloqueado agora.
        defaultSortKey="blocking_session_id"
        emptyMessage="Nenhuma conexão de usuário ativa."
        rowClassName={(r) => (r.blocking_session_id > 0 ? "bg-critical/10" : "")}
      />
    </div>
  );
}

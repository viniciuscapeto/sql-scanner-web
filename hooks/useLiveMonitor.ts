"use client";

import { useEffect, useState } from "react";
import type { ConnFormValues, LiveSession } from "@/lib/types";
import { RULES } from "@/lib/rules";

export function useLiveMonitor(conn: ConnFormValues, enabled: boolean, intervalMs: number = RULES.live.pollMs) {
  const [sessions, setSessions] = useState<LiveSession[]>([]);
  const [blockedCount, setBlockedCount] = useState(0);
  const [headBlockers, setHeadBlockers] = useState<number[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    // Próximo ciclo só depois da resposta: com servidor lento, um setInterval empilhava
    // requisições (cada uma abrindo conexão nova no SQL Server).
    async function tick() {
      try {
        const res = await fetch("/api/live", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(conn),
        });
        const data = await res.json();
        if (cancelled) return;
        if (data.ok) {
          setSessions(data.sessions);
          setBlockedCount(data.blocked_count);
          setHeadBlockers(data.head_blockers ?? []);
          setError(null);
        } else {
          setError(data.error);
        }
      } catch (e) {
        if (!cancelled) setError((e as Error).message);
      } finally {
        if (!cancelled) timer = setTimeout(tick, intervalMs);
      }
    }

    tick();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, conn.server, conn.authMode, conn.user, conn.password, intervalMs]);

  return { sessions, blockedCount, headBlockers, error };
}

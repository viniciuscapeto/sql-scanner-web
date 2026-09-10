"use client";

import { useEffect, useRef, useState } from "react";
import type { ConnFormValues, LiveSession } from "@/lib/types";

export function useLiveMonitor(conn: ConnFormValues, enabled: boolean, intervalMs = 4000) {
  const [sessions, setSessions] = useState<LiveSession[]>([]);
  const [blockedCount, setBlockedCount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;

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
          setError(null);
        } else {
          setError(data.error);
        }
      } catch (e) {
        if (!cancelled) setError((e as Error).message);
      }
    }

    tick();
    timer.current = setInterval(tick, intervalMs);
    return () => {
      cancelled = true;
      if (timer.current) clearInterval(timer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, conn.server, conn.authMode, conn.user, conn.password, intervalMs]);

  return { sessions, blockedCount, error };
}

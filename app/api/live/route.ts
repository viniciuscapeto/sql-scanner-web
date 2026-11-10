import { NextRequest, NextResponse } from "next/server";
import { getConnection } from "@/lib/db/connection";
import { LIVE_MONITOR_SQL } from "@/lib/db/queries";
import { safeFloat } from "@/lib/format";
import { headBlockers, isBlocked } from "@/lib/rules";
import type { LiveSession } from "@/lib/types";

export async function POST(req: NextRequest) {
  const d = await req.json();
  try {
    const pool = await getConnection({
      server: d.server,
      authMode: d.authMode,
      user: d.user,
      password: d.password,
    });
    let sessions: LiveSession[] = [];
    try {
      const r = await pool.request().query(LIVE_MONITOR_SQL);
      sessions = r.recordset.map((row) => ({
        session_id: row.session_id,
        database_name: row.database_name ?? "",
        status: row.status ?? "",
        login_name: row.login_name ?? "",
        host_name: row.host_name ?? "",
        program_name: row.program_name ?? "",
        cpu_time: safeFloat(row.cpu_time),
        elapsed_sec: safeFloat(row.elapsed_sec),
        wait_type: row.wait_type ?? "",
        wait_sec: safeFloat(row.wait_sec),
        blocking_session_id: row.blocking_session_id ?? 0,
        current_query: (row.current_query ?? "").toString().trim(),
        blocker_query: (row.blocker_query ?? "").toString().trim(),
        blocker_idle: row.blocker_idle === 1,
        blocker_login: row.blocker_login ?? "",
        blocker_host: row.blocker_host ?? "",
        blocker_database: row.blocker_database ?? "",
      }));
    } finally {
      await pool.close();
    }
    return NextResponse.json({
      ok: true,
      sessions,
      blocked_count: sessions.filter(isBlocked).length,
      head_blockers: headBlockers(sessions),
    });
  } catch (e) {
    return NextResponse.json({ ok: false, error: (e as Error).message });
  }
}

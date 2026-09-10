import { NextRequest, NextResponse } from "next/server";
import { getConnection } from "@/lib/db/connection";
import { LIST_DATABASES_SQL } from "@/lib/db/queries";

export async function POST(req: NextRequest) {
  const d = await req.json();
  try {
    const pool = await getConnection({
      server: d.server,
      authMode: d.authMode,
      user: d.user,
      password: d.password,
    });
    try {
      const r = await pool.request().query(LIST_DATABASES_SQL);
      return NextResponse.json({ ok: true, databases: r.recordset.map((row) => row.name as string) });
    } finally {
      await pool.close();
    }
  } catch (e) {
    // Sem isto a falha só aparece como toast no navegador — ter o motivo no log
    // do servidor foi o que permitiu achar a colisão de driver da lib mssql.
    console.error("[/api/connect]", d.server, d.authMode, (e as Error).message);
    return NextResponse.json({ ok: false, error: (e as Error).message });
  }
}

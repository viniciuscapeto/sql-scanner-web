import { NextResponse } from "next/server";
import { getOracleDumps } from "@/lib/oracle/dumps";

// Lê o Outlook do PC (com cache curto no servidor); ?refresh=1 força uma nova leitura.
export async function GET(req: Request) {
  const force = new URL(req.url).searchParams.get("refresh") === "1";
  try {
    return NextResponse.json({ ok: true, ...(await getOracleDumps(force)) });
  } catch (e) {
    return NextResponse.json({ ok: false, error: (e as Error).message });
  }
}

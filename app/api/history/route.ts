import { NextResponse } from "next/server";
import { listScans } from "@/lib/db/history";

export async function GET() {
  try {
    return NextResponse.json({ ok: true, scans: listScans() });
  } catch (e) {
    return NextResponse.json({ ok: false, error: (e as Error).message });
  }
}

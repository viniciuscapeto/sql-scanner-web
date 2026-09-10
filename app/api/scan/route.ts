import { NextRequest, NextResponse } from "next/server";
import { runScan, ScanInProgressError } from "@/lib/db/scan";

export async function POST(req: NextRequest) {
  const d = await req.json();
  try {
    const result = await runScan({
      server: d.server,
      authMode: d.authMode,
      user: d.user,
      password: d.password,
      databases: d.databases ?? [],
      force: d.force ?? false,
    });
    return NextResponse.json(result);
  } catch (e) {
    if (e instanceof ScanInProgressError) {
      return NextResponse.json({ errors: [e.message], in_progress: true }, { status: 409 });
    }
    return NextResponse.json({ errors: [(e as Error).message] }, { status: 500 });
  }
}

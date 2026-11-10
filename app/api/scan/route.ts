import { NextRequest, NextResponse } from "next/server";
import { runScan, ScanConnectionError, ScanInProgressError } from "@/lib/db/scan";

export async function POST(req: NextRequest) {
  const d = await req.json();
  if (!d.server || typeof d.server !== "string") {
    return NextResponse.json({ errors: ["Informe o servidor."] }, { status: 400 });
  }
  const databases = Array.isArray(d.databases) ? d.databases.filter((x: unknown) => typeof x === "string") : [];
  try {
    const result = await runScan({
      server: d.server,
      authMode: d.authMode,
      user: d.user,
      password: d.password,
      databases,
      force: d.force ?? false,
    });
    return NextResponse.json(result);
  } catch (e) {
    if (e instanceof ScanInProgressError) {
      return NextResponse.json({ errors: [e.message], in_progress: true }, { status: 409 });
    }
    if (e instanceof ScanConnectionError) {
      return NextResponse.json({ errors: [e.message] }, { status: 502 });
    }
    return NextResponse.json({ errors: [(e as Error).message] }, { status: 500 });
  }
}

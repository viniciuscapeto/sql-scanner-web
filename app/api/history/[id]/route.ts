import { NextRequest, NextResponse } from "next/server";
import { getScan, updateLabel, deleteScan } from "@/lib/db/history";

interface Params {
  params: Promise<{ id: string }>;
}

export async function GET(_req: NextRequest, { params }: Params) {
  const { id } = await params;
  try {
    const scan = getScan(Number(id));
    if (!scan) return NextResponse.json({ ok: false, error: "Varredura não encontrada" });
    return NextResponse.json({ ok: true, data: scan.payload, label: scan.label });
  } catch (e) {
    return NextResponse.json({ ok: false, error: (e as Error).message });
  }
}

export async function PATCH(req: NextRequest, { params }: Params) {
  const { id } = await params;
  const d = await req.json();
  try {
    updateLabel(Number(id), String(d.label ?? "").trim().slice(0, 200));
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ ok: false, error: (e as Error).message });
  }
}

export async function DELETE(_req: NextRequest, { params }: Params) {
  const { id } = await params;
  try {
    deleteScan(Number(id));
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ ok: false, error: (e as Error).message });
  }
}

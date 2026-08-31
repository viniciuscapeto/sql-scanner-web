"use client";

import { AlertCircle } from "lucide-react";
import type { SlowMatch } from "@/hooks/useSlowQueryWatch";

export default function SlowWatchBanner({ matches }: { matches: SlowMatch[] }) {
  if (!matches.length) return null;
  return (
    <div className="mb-3.5 flex flex-col gap-1 rounded-lg border border-critical/30 bg-critical/10 px-4 py-2.5 text-sm text-critical">
      <strong className="flex items-center gap-1.5">
        <AlertCircle size={15} className="shrink-0" />
        {matches.length} query(s) historicamente lenta(s) {matches.length > 1 ? "estão" : "está"} rodando agora:
      </strong>
      {matches.slice(0, 3).map((m) => (
        <span key={m.session_id} className="truncate font-mono text-[12px]">
          SPID {m.session_id} · {m.database_name} · {m.elapsed_sec}s — {m.query_text.slice(0, 140)}
        </span>
      ))}
    </div>
  );
}

"use client";

import type { Toast } from "@/hooks/useToast";

export default function ToastStack({ toasts }: { toasts: Toast[] }) {
  if (!toasts.length) return null;
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex flex-col gap-2">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`flex items-center gap-2 rounded-md border px-4 py-2 text-sm shadow-lg ${
            t.error
              ? "border-critical/40 bg-critical/15 text-critical"
              : "border-ok/40 bg-ok/15 text-ok"
          }`}
        >
          {t.icon && <t.icon size={15} className="shrink-0" />}
          {t.message}
        </div>
      ))}
    </div>
  );
}

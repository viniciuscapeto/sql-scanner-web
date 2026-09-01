"use client";

import type { Toast } from "@/hooks/useToast";

export default function ToastStack({ toasts }: { toasts: Toast[] }) {
  if (!toasts.length) return null;
  return (
    // Sem largura própria, o toast cresceria pra caber o texto numa linha só e vazaria da
    // tela em telas estreitas (fixed não recorta como overflow faria). `w-full` no item faz
    // ele esticar até essa largura e quebrar linha em vez de vazar.
    <div className="pointer-events-none fixed bottom-4 right-4 left-4 z-[60] flex flex-col items-end gap-2 sm:left-auto">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`flex w-full animate-slide-up items-center gap-2 rounded-md border px-4 py-2 text-sm shadow-lg sm:w-auto sm:max-w-sm ${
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

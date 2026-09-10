"use client";

import LoadingRing from "@/components/LoadingRing";

// Cobre só a área de conteúdo central (não o header nem a sidebar) enquanto a varredura
// está rodando — pode levar dezenas de segundos, então além do spinner no botão, o load
// grande no meio deixa claro que o app está trabalhando e não travado. Fica por cima do
// resultado anterior (se houver) com um leve blur, em vez de escondê-lo de vez.
export default function ScanningOverlay() {
  return (
    <div className="absolute inset-0 z-10 flex animate-fade-in flex-col items-center justify-center gap-5 bg-bg/85 backdrop-blur-[2px]">
      <LoadingRing />
      <div className="flex animate-scale-in flex-col items-center gap-1 text-center">
        <p className="font-display text-base font-bold uppercase tracking-wide text-fg">Varrendo bancos de dados</p>
        <p className="font-mono text-xs text-muted">Coletando métricas de performance…</p>
      </div>
    </div>
  );
}

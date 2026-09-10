"use client";

import LoadingRing from "@/components/LoadingRing";

interface ConnectingOverlayProps {
  server: string;
}

// Cobre a tela inteira enquanto a conexão com o banco está em andamento — a requisição
// pode levar alguns segundos e sem isso a UI fica "travada" sem feedback nenhum.
export default function ConnectingOverlay({ server }: ConnectingOverlayProps) {
  return (
    <div className="fixed inset-0 z-50 flex animate-fade-in flex-col items-center justify-center gap-5 bg-black/70 p-4 backdrop-blur-[2px]">
      <LoadingRing />
      <div className="flex animate-scale-in flex-col items-center gap-1 text-center">
        <p className="font-display text-base font-bold uppercase tracking-wide text-fg">Conectando ao servidor</p>
        <p className="font-mono text-xs text-muted">{server || "—"}</p>
      </div>
    </div>
  );
}

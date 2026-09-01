"use client";

import type { ReactNode } from "react";

interface ModalProps {
  title: ReactNode;
  content: string;
  onClose: () => void;
}

export default function Modal({ title, content, onClose }: ModalProps) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(content);
    } catch {
      // clipboard indisponível — ignora silenciosamente
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex animate-fade-in items-center justify-center bg-black/70 p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[80vh] w-full max-w-3xl animate-scale-in flex-col gap-3 rounded-lg border border-border bg-panel p-4 shadow-2xl"
      >
        <h3 className="flex items-center gap-1.5 text-sm font-semibold text-fg">{title}</h3>
        <pre className="overflow-auto rounded-md border border-border bg-bg p-3 font-mono text-[13px] leading-relaxed text-fg whitespace-pre-wrap">
          {content}
        </pre>
        <div className="flex gap-2">
          <button
            onClick={copy}
            className="flex-1 rounded-md bg-accent px-3 py-2 text-sm font-medium text-bg hover:opacity-90"
          >
            Copiar
          </button>
          <button
            onClick={onClose}
            className="flex-1 rounded-md border border-border px-3 py-2 text-sm font-medium text-fg hover:bg-panel-2"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
}

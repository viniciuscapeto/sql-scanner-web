"use client";

import { useCallback, useSyncExternalStore } from "react";

const STORAGE_KEY = "sidebar-open";

/**
 * Estado de aberta/recolhida da Sidebar, persistido no localStorage.
 *
 * Usa `useSyncExternalStore` em vez de `useState` + `useEffect` porque o valor só existe
 * no cliente: o snapshot do servidor é sempre `true` (barra aberta no HTML do SSR) e o
 * React troca pelo valor real do localStorage logo após a hidratação, sem efeito e sem
 * divergência de hidratação.
 */
const listeners = new Set<() => void>();
let cached: boolean | null = null;

function getSnapshot(): boolean {
  if (cached === null) {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      // Sem preferência salva ainda (primeira visita): abre em telas grandes (empurra o
      // conteúdo), mas começa fechada no celular (onde ela vira uma gaveta por cima da
      // tela) — senão o primeiro clique do usuário seria fechar algo que cobre tudo.
      // 1024px é o breakpoint `lg` do Tailwind, o mesmo usado nas classes da Sidebar.
      cached = stored !== null ? stored !== "false" : window.matchMedia("(min-width: 1024px)").matches;
    } catch {
      // localStorage/matchMedia indisponível — segue sem persistir, assume aberta
      cached = true;
    }
  }
  return cached;
}

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  return () => {
    listeners.delete(onChange);
  };
}

export function useSidebar() {
  const sidebarOpen = useSyncExternalStore(subscribe, getSnapshot, () => true);

  const toggleSidebar = useCallback(() => {
    cached = !getSnapshot();
    try {
      localStorage.setItem(STORAGE_KEY, String(cached));
    } catch {
      // localStorage indisponível (modo privado, etc.) — segue sem persistir
    }
    for (const onChange of listeners) onChange();
  }, []);

  return { sidebarOpen, toggleSidebar };
}

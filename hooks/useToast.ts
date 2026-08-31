"use client";

import { useCallback, useRef, useState } from "react";
import type { LucideIcon } from "lucide-react";

export interface Toast {
  id: number;
  message: string;
  error: boolean;
  icon?: LucideIcon;
}

export function useToast() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(0);

  const showToast = useCallback((message: string, error = false, icon?: LucideIcon) => {
    const id = nextId.current++;
    setToasts((t) => [...t, { id, message, error, icon }]);
    setTimeout(() => {
      setToasts((t) => t.filter((x) => x.id !== id));
    }, 3500);
  }, []);

  return { toasts, showToast };
}

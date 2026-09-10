"use client";

interface LoadingRingProps {
  size?: number;
}

// Anel giratório com gradiente cônico — o "load" usado nos overlays de conexão e de
// varredura. `size` controla o diâmetro em px; a espessura do traço fica fixa (na máscara).
export default function LoadingRing({ size = 80 }: LoadingRingProps) {
  return (
    <div className="relative flex animate-scale-in items-center justify-center" style={{ height: size, width: size }}>
      <span className="absolute inset-0 rounded-full border-2 border-accent/50 animate-ping" />
      <span
        className="absolute inset-0 animate-spin rounded-full"
        style={{
          background: "conic-gradient(from 0deg, transparent 0%, var(--color-accent) 85%)",
          WebkitMask: "radial-gradient(farthest-side, transparent calc(100% - 3px), #000 calc(100% - 3px))",
          mask: "radial-gradient(farthest-side, transparent calc(100% - 3px), #000 calc(100% - 3px))",
        }}
      />
      <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-accent shadow-[0_0_12px_var(--color-accent)]" />
    </div>
  );
}

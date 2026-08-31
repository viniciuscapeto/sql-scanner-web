export default function CodeSnip({ text, onClick }: { text: string; onClick?: (e: React.MouseEvent) => void }) {
  return (
    <div
      onClick={onClick}
      title={text}
      className="max-w-[380px] cursor-pointer overflow-hidden text-ellipsis whitespace-nowrap rounded-[5px] border border-border bg-bg px-2 py-1 font-mono text-[11px] text-muted transition-colors hover:border-accent hover:text-fg"
    >
      {text || "—"}
    </div>
  );
}

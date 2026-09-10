import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Drivers nativos: precisam ser resolvidos via require() em tempo de
  // execução (endereçam .node bindings), não empacotados pelo bundler.
  serverExternalPackages: ["mssql", "msnodesqlv8", "better-sqlite3"],
  // Build self-hosted enxuto (Docker/VM) — next start roda a partir de
  // .next/standalone sem precisar do node_modules completo.
  output: "standalone",
};

export default nextConfig;

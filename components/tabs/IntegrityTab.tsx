"use client";

import { Info, Wrench, ShieldCheck, ClipboardList, AlertTriangle, CheckCircle2, AlertCircle, Package } from "lucide-react";
import DataTable, { type Column } from "@/components/DataTable";
import Badge from "@/components/Badge";
import SuggestionPanel, { type SuggestionItem } from "@/components/SuggestionPanel";
import type { IntegrityRow } from "@/lib/types";

export default function IntegrityTab({ rows }: { rows: IntegrityRow[] }) {
  const issues = rows.filter((r) => r.status !== "OK");
  const hasIssues = issues.length > 0;

  const items: SuggestionItem[] = [
    {
      icon: Info,
      // Sem banco com problema, a explicação do erro é só contexto — não pinta de vermelho.
      tone: hasIssues ? "critical" : "info",
      text: (
        <>
          <strong>O erro &quot;0xe0008443 - SQL Database consistency checks have failed&quot;</strong> no Veritas
          Backup Exec indica que o SQL Server encontrou inconsistências internas durante a verificação de backup. As
          causas mais comuns são: <strong>páginas suspeitas</strong> (corrupção de disco), <strong>PAGE_VERIFY</strong>{" "}
          diferente de CHECKSUM, ou banco não ONLINE.
        </>
      ),
    },
    {
      icon: Wrench,
      // O REPAIR_ALLOW_DATA_LOSS pode destruir dados — merece destaque mesmo sem problema aberto.
      tone: "warn",
      text: (
        <>
          <strong>O que fazer em bancos com problema:</strong> execute{" "}
          <code>DBCC CHECKDB (&apos;nome_banco&apos;) WITH NO_INFOMSGS, ALL_ERRORMSGS</code> no SSMS para o
          diagnóstico completo. Se houver corrupção, use{" "}
          <code>DBCC CHECKDB (&apos;nome_banco&apos;, REPAIR_ALLOW_DATA_LOSS)</code> — atenção: pode haver perda de
          dados.
        </>
      ),
    },
    {
      icon: ShieldCheck,
      text: (
        <>
          <strong>Prevenção:</strong> configure <code>ALTER DATABASE [nome] SET PAGE_VERIFY CHECKSUM</code> em todos
          os bancos. O CHECKSUM detecta corrupção no momento da leitura, antes que o problema se espalhe.
        </>
      ),
    },
    {
      icon: ClipboardList,
      text: (
        <>
          <strong>Páginas suspeitas:</strong> a tabela <code>msdb.dbo.suspect_pages</code> registra páginas com erro
          de I/O. Se aparecer alguma, é sinal de problema no disco ou arquivo de dados corrompido.
        </>
      ),
    },
  ];

  const columns: Column<IntegrityRow>[] = [
    {
      key: "database_name",
      header: "Banco",
      sortValue: (r) => r.database_name,
      render: (r) => <Badge color="blue">{r.database_name}</Badge>,
    },
    {
      key: "state_desc",
      header: "Estado",
      sortValue: (r) => r.state_desc,
      render: (r) => <Badge color={r.state_desc === "ONLINE" ? "ok" : "red"}>{r.state_desc}</Badge>,
    },
    { key: "recovery_model", header: "Recovery Model", sortValue: (r) => r.recovery_model, render: (r) => r.recovery_model },
    {
      key: "suspect_pages",
      header: "Pág. Suspeitas",
      align: "right",
      sortValue: (r) => r.suspect_pages,
      render: (r) => <Badge color={r.suspect_pages > 0 ? "red" : "ok"}>{r.suspect_pages}</Badge>,
    },
    {
      key: "page_verify",
      header: "PAGE_VERIFY",
      sortValue: (r) => r.page_verify,
      render: (r) => (
        <Badge color={r.page_verify === "CHECKSUM" ? "ok" : r.page_verify === "TORN_PAGE_DETECTION" ? "warn" : "red"}>
          {r.page_verify || "NONE"}
        </Badge>
      ),
    },
    {
      key: "status",
      header: "Diagnóstico",
      sortValue: (r) => r.status,
      render: (r) => (
        <span className={`inline-flex items-center gap-1 ${r.status === "OK" ? "text-ok" : "text-critical"}`}>
          {r.status === "OK" ? <CheckCircle2 size={13} /> : <AlertTriangle size={13} />}
          {r.status === "OK" ? "OK" : r.status}
        </span>
      ),
    },
  ];

  return (
    <div>
      <SuggestionPanel
        title={
          <>
            {hasIssues ? <AlertTriangle size={15} /> : <CheckCircle2 size={15} />}
            {hasIssues
              ? `${issues.length} banco(s) com possível problema de integridade`
              : "Nenhum problema de integridade detectado"}
          </>
        }
        titleColor={hasIssues ? "var(--color-critical)" : "var(--color-ok)"}
        bg={
          hasIssues
            ? "color-mix(in oklab, var(--color-critical) 8%, transparent)"
            : "color-mix(in oklab, var(--color-ok) 8%, transparent)"
        }
        border={
          hasIssues
            ? "color-mix(in oklab, var(--color-critical) 28%, transparent)"
            : "color-mix(in oklab, var(--color-ok) 25%, transparent)"
        }
        items={items}
      />

      <div className="mb-3.5 font-display text-lg font-bold uppercase tracking-wide">Status de integridade por banco</div>
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(r) => r.database_name}
        defaultSortKey="suspect_pages"
        emptyMessage="Nenhum dado de integridade coletado."
        rowClassName={(r) => (r.status !== "OK" ? "bg-critical/10" : "")}
      />

      {hasIssues && (
        <div className="mt-4 rounded-lg border border-critical/20 bg-critical/[.07] p-4">
          <div className="mb-2.5 flex items-center gap-1.5 font-display text-sm font-bold uppercase tracking-wide text-critical">
            <AlertCircle size={15} /> Comandos de diagnóstico para bancos com problema
          </div>
          {issues.map((r) => (
            <div key={r.database_name} className="mb-2.5">
              <div className="mb-1 flex items-center gap-1.5 text-[11px] text-muted">
                <Package size={12} /> {r.database_name} — {r.status}
              </div>
              <div className="rounded border border-border bg-bg px-3 py-2 font-mono text-[11px] text-accent">
                DBCC CHECKDB (&apos;{r.database_name}&apos;) WITH NO_INFOMSGS, ALL_ERRORMSGS;
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

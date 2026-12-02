"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  LayoutGrid,
  Turtle,
  Search,
  Trash2,
  HardDrive,
  Link2,
  Zap,
  ClipboardList,
  ShieldCheck,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Hourglass,
  Bot,
  DatabaseBackup,
} from "lucide-react";
import Sidebar from "@/components/Sidebar";
import Spine, { type TabDef } from "@/components/Spine";
import Modal from "@/components/Modal";
import ConnectingOverlay from "@/components/ConnectingOverlay";
import ScanningOverlay from "@/components/ScanningOverlay";
import ToastStack from "@/components/ToastStack";
import ThemeToggle from "@/components/ThemeToggle";
import OverviewTab from "@/components/tabs/OverviewTab";
import SlowQueriesTab from "@/components/tabs/SlowQueriesTab";
import MissingIndexesTab from "@/components/tabs/MissingIndexesTab";
import UnusedIndexesTab from "@/components/tabs/UnusedIndexesTab";
import TableSpaceTab from "@/components/tabs/TableSpaceTab";
import ConnectionsTab from "@/components/tabs/ConnectionsTab";
import IntegrityTab from "@/components/tabs/IntegrityTab";
import BackupsTab from "@/components/tabs/BackupsTab";
import LiveMonitorTab from "@/components/tabs/LiveMonitorTab";
import HistoryTab from "@/components/tabs/HistoryTab";
import ChatTab from "@/components/tabs/ChatTab";
import { useToast } from "@/hooks/useToast";
import { useSlowQueryWatch } from "@/hooks/useSlowQueryWatch";
import { useSidebar } from "@/hooks/useSidebar";
import { useTheme } from "@/hooks/useTheme";
import type { ConnFormValues, ScanResult, TabKey } from "@/lib/types";
import { summarizeScan, uptimeDays } from "@/lib/rules";

/**
 * Marca (no sessionStorage) que esta aba já tem varredura carregada. Sobrevive ao F5, mas some
 * ao fechar a aba: a primeira abertura começa vazia e um recarregamento reabre a última varredura.
 */
const SESSION_KEY = "sql-scanner-tem-varredura";

function markSessionHasScan() {
  try {
    sessionStorage.setItem(SESSION_KEY, "1");
  } catch {
    // sessionStorage indisponível — só não reabre no F5
  }
}

function sessionHasScan(): boolean {
  try {
    return sessionStorage.getItem(SESSION_KEY) === "1";
  } catch {
    return false;
  }
}

/** Última varredura salva no histórico — reaberta no F5 para não precisar varrer de novo. */
async function requestLatestScan(): Promise<ScanResult | null> {
  if (!sessionHasScan()) return null;
  const list = await fetch("/api/history").then((r) => r.json());
  const id = list?.ok ? list.scans?.[0]?.id : undefined;
  if (id == null) return null;
  const scan = await fetch(`/api/history/${id}`).then((r) => r.json());
  return scan?.ok ? (scan.data as ScanResult) : null;
}

const DEFAULT_CONN: ConnFormValues = {
  // Instância usada no dia a dia — vem preenchida pra não digitar a cada abertura.
  server: "172.16.5.150\\prdb01",
  authMode: "sql",
  user: "",
  password: "",
};

export default function Home() {
  const [conn, setConn] = useState<ConnFormValues>(DEFAULT_CONN);
  const [databases, setDatabases] = useState<string[]>([]);
  const [selectedDbs, setSelectedDbs] = useState<Set<string>>(new Set());
  const [connecting, setConnecting] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [result, setResult] = useState<ScanResult | null>(null);
  const [activeTab, setActiveTab] = useState<TabKey>("overview");
  const [modal, setModal] = useState<{ title: ReactNode; content: string } | null>(null);

  const { toasts, showToast } = useToast();
  const { sidebarOpen, toggleSidebar } = useSidebar();
  const slowMatches = useSlowQueryWatch(conn, result?.slow_queries ?? [], !!result);
  const { theme, toggleTheme } = useTheme();

  useEffect(() => {
    let alive = true;
    requestLatestScan()
      .then((last) => {
        if (!alive || !last) return;
        // Se o usuário já varreu antes da resposta chegar, mantém o resultado novo.
        setResult((cur) => cur ?? last);
      })
      .catch(() => {
        // histórico indisponível: segue com a tela vazia, como antes
      });
    return () => {
      alive = false;
    };
  }, []);

  function patchConn(patch: Partial<ConnFormValues>) {
    setConn((c) => ({ ...c, ...patch }));
  }

  function toggleDb(db: string) {
    setSelectedDbs((s) => {
      const next = new Set(s);
      if (next.has(db)) next.delete(db);
      else next.add(db);
      return next;
    });
  }

  function toggleAllDbs(checked: boolean) {
    setSelectedDbs(checked ? new Set(databases) : new Set());
  }

  async function connect() {
    setConnecting(true);
    try {
      const res = await fetch("/api/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(conn),
      });
      const data = await res.json();
      if (!data.ok) {
        showToast(data.error, true, XCircle);
        return;
      }
      setDatabases(data.databases);
      setSelectedDbs(new Set(data.databases));
      showToast(`Conectado — ${data.databases.length} banco(s) encontrado(s)`, false, CheckCircle2);
    } catch (e) {
      showToast(`Erro de rede: ${(e as Error).message}`, true, XCircle);
    } finally {
      setConnecting(false);
    }
  }

  async function scan(force = false) {
    setScanning(true);
    try {
      const res = await fetch("/api/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...conn, databases: [...selectedDbs], force }),
      });
      const data = await res.json();
      if (res.status === 409) {
        showToast(data.errors?.[0] ?? "Varredura em andamento.", true, Hourglass);
        return;
      }
      if (!res.ok) {
        showToast(data.errors?.[0] ?? "Falha ao varrer o banco.", true, XCircle);
        return;
      }
      setResult(data);
      markSessionHasScan();
      setActiveTab("overview");
      if (data.errors?.length) {
        showToast(`Varredura concluída com ${data.errors.length} erro(s).`, true, AlertTriangle);
      } else {
        showToast(
          data.from_cache ? "Resultado reaproveitado (varredura recente com os mesmos parâmetros)" : "Varredura concluída.",
          false,
          data.from_cache ? Zap : CheckCircle2
        );
      }
    } catch (e) {
      showToast(`Erro: ${(e as Error).message}`, true, XCircle);
    } finally {
      setScanning(false);
    }
  }

  function exportJson() {
    if (!result) return;
    const blob = new Blob([JSON.stringify(result, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `scan_${result.scanned_at.replace(/[/:]/g, "-").replace(" ", "_")}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function openFromHistory(r: ScanResult) {
    setResult(r);
    markSessionHasScan();
  }

  function showQuery(title: ReactNode, text: string) {
    setModal({ title, content: text });
  }

  const summary = useMemo(() => (result ? summarizeScan(result) : null), [result]);
  const recoveryModels = useMemo(
    () => Object.fromEntries((result?.integrity ?? []).map((r) => [r.database_name, r.recovery_model])),
    [result]
  );

  const tabs: TabDef[] = [
    { key: "overview", label: "Visão Geral", icon: LayoutGrid },
    { key: "slow", label: "Queries Lentas", icon: Turtle, count: summary?.slow_over_threshold, alert: true },
    { key: "missing", label: "Índices Ausentes", icon: Search, count: summary?.missing_high, alert: true },
    { key: "unused", label: "Índices Não Usados", icon: Trash2, count: result?.unused_indexes.length },
    { key: "space", label: "Espaço", icon: HardDrive },
    { key: "conns", label: "Conexões", icon: Link2, count: result?.connections.length },
    { key: "live", label: "Monitor ao Vivo", icon: Zap },
    {
      key: "integrity",
      label: "Integridade",
      icon: ShieldCheck,
      count: summary?.integrity_alerts,
      alert: true,
    },
    { key: "backups", label: "Backups", icon: DatabaseBackup, count: summary?.backup_alerts, alert: true },
    { key: "history", label: "Histórico", icon: ClipboardList },
    { key: "chat", label: "Pergunte ao banco", icon: Bot },
  ];

  // Abas que funcionam sem varredura carregada — só precisam da conexão (ou do histórico salvo).
  const independeDaVarredura = activeTab === "live" || activeTab === "history" || activeTab === "chat";

  return (
    <div className="flex h-screen flex-col bg-bg text-fg">
      <header className="flex items-center gap-3 border-b border-border bg-panel px-4 py-3">
        <span className="font-mono text-sm text-ok">●</span>
        <h1 className="min-w-0 truncate font-display text-base font-bold uppercase tracking-wide">
          SQL Server Performance Scanner
        </h1>
        {/* Escondido em telas estreitas — some antes do título, que é a informação principal. */}
        <span className="ml-auto hidden shrink-0 font-mono text-xs text-muted sm:block">
          {result ? `última varredura: ${result.scanned_at}` : "aguardando varredura…"}
        </span>
        <ThemeToggle theme={theme} onToggle={toggleTheme} />
      </header>

      <div className="flex min-h-0 flex-1">
        <Spine
          tabs={tabs}
          active={activeTab}
          onChange={setActiveTab}
          connectionOpen={sidebarOpen}
          onToggleConnection={toggleSidebar}
        />

        <div className="relative flex min-h-0 flex-1 overflow-hidden">
          {/* Backdrop da gaveta — só visível abaixo de `lg` (a Sidebar empurra o conteúdo a
              partir daí, sem overlay). Fica sempre montado e anima a opacidade em vez de
              aparecer/sumir seco; `pointer-events-none` some do caminho do clique quando
              invisível. Clicar nele fecha a gaveta. */}
          <div
            onClick={toggleSidebar}
            aria-hidden="true"
            className={`absolute inset-0 z-20 bg-black/50 transition-opacity duration-200 lg:hidden ${
              sidebarOpen ? "opacity-100" : "pointer-events-none opacity-0"
            }`}
          />
          <Sidebar
            conn={conn}
            onConnChange={patchConn}
            databases={databases}
            selectedDbs={selectedDbs}
            onToggleDb={toggleDb}
            onToggleAll={toggleAllDbs}
            onConnect={connect}
            onScan={() => scan(false)}
            onExport={exportJson}
            connecting={connecting}
            scanning={scanning}
            hasResult={!!result}
            collapsed={!sidebarOpen}
          />

          <main className="relative flex min-w-0 flex-1 flex-col">
            {scanning && <ScanningOverlay />}
            <div className="flex-1 overflow-auto p-4">
              {activeTab === "live" && <LiveMonitorTab conn={conn} onShowQuery={showQuery} />}
              {activeTab === "history" && <HistoryTab onOpenScan={openFromHistory}showToast={showToast} theme={theme} />}
              {activeTab === "chat" && <ChatTab conn={conn} databases={databases} result={result} />}
              {!independeDaVarredura && !result && (
                <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-muted">
                  <p className="max-w-sm text-sm">
                    Configure a conexão ao lado, selecione os bancos e clique em{" "}
                    <strong className="text-fg">Iniciar varredura</strong> para identificar pontos de melhoria de
                    performance.
                  </p>
                </div>
              )}
              {result && !independeDaVarredura && (
                <>
                  {activeTab === "overview" && (
                    <OverviewTab result={result} onNavigate={setActiveTab} onShowQuery={showQuery} />
                  )}
                  {activeTab === "slow" && (
                    <SlowQueriesTab rows={result.slow_queries} onShowQuery={showQuery} slowMatches={slowMatches} />
                  )}
                  {activeTab === "missing" && (
                    <MissingIndexesTab rows={result.missing_indexes} onShowQuery={showQuery} />
                  )}
                  {activeTab === "unused" && (
                    <UnusedIndexesTab rows={result.unused_indexes} uptimeDays={uptimeDays(result)} />
                  )}
                  {activeTab === "space" && (
                    <TableSpaceTab
                      dbSizes={result.db_sizes}
                      tableSpace={result.table_space}
                      recoveryModels={recoveryModels}
                    />
                  )}
                  {activeTab === "conns" && <ConnectionsTab rows={result.connections} onShowQuery={showQuery} />}
                  {activeTab === "integrity" && <IntegrityTab rows={result.integrity} />}
                  {activeTab === "backups" && <BackupsTab rows={result.backups} onShowQuery={showQuery} />}
                </>
              )}
            </div>
          </main>
        </div>
      </div>

      {modal && <Modal title={modal.title} content={modal.content} onClose={() => setModal(null)} />}
      {connecting && <ConnectingOverlay server={conn.server} />}
      <ToastStack toasts={toasts} />
    </div>
  );
}

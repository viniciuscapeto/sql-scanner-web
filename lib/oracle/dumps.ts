import { execFile } from "node:child_process";
import { RULES, fmtAge } from "../rules";
import type { OracleDump, OracleDumpRow } from "../types";

/**
 * Backups Oracle (Data Pump) — os servidores mandam um e-mail por export, por volta de 01h,
 * de monitoracao_DATAPUMP, assunto "Datapump <Banco> - Longos", com o .log do expdp anexado.
 * A leitura é pelo Outlook CLÁSSICO aberto neste PC (COM): o Outlook novo não tem automação.
 *
 * Regras combinadas com o usuário:
 * - O corpo do e-mail diz "Execucao do export OK" até quando falha → a situação vem do LOG.
 * - Alguns bancos mandam 2 logs por dia: o menor é de um servidor antigo que ainda faz dump.
 *   Vale sempre o de MAIOR "Total estimation" (GB); os outros são descartados.
 * - ORA-39139 (Data Pump não exporta objeto XMLSchema do schema de exemplo OE) é esperado.
 */

const FOLDER_PATTERN = "Arquivos de LOG di*";
const DAYS_BACK = 8;
const CACHE_TTL_MS = 5 * 60_000;
/** Erros que aparecem em todo export e não indicam problema. */
const IGNORED_ERRORS = ["ORA-39139"];
/** Sem export há mais que isso = crítico (o alerta começa em RULES.backup.dailyMaxAgeHours). */
const CRITICAL_AGE_HOURS = 50;

interface RawMail {
  subject: string;
  received: string;
  file: string;
  log: string;
}

const PS_SCRIPT = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
try { $o = New-Object -ComObject Outlook.Application } catch { throw 'Outlook clássico não disponível neste PC.' }
$ns = $o.GetNamespace('MAPI')
$p = $null
foreach ($st in $ns.Folders) { foreach ($f in $st.Folders) { if ($f.Name -like '${FOLDER_PATTERN}') { $p = $f; break } }; if ($p) { break } }
if (-not $p) { throw 'Pasta "Arquivos de LOG diários" não encontrada. O Outlook clássico está aberto e logado?' }
$cut = (Get-Date).AddDays(-${DAYS_BACK})
$items = $p.Items; $items.Sort('[ReceivedTime]', $true)
$tmp = Join-Path $env:TEMP ('oradump_' + [guid]::NewGuid()); New-Item -ItemType Directory $tmp | Out-Null
$out = New-Object System.Collections.ArrayList
try {
  foreach ($m in $items) {
    try { $rt = $m.ReceivedTime } catch { continue }
    if ($rt -lt $cut) { break }
    if ($m.Subject -notmatch 'Datapump') { continue }
    $log = ''; $fn = ''
    if ($m.Attachments.Count -ge 1) {
      $a = $m.Attachments.Item(1); $fn = $a.FileName
      $f = Join-Path $tmp ([guid]::NewGuid().ToString() + '.log'); $a.SaveAsFile($f)
      $log = [IO.File]::ReadAllText($f, [Text.Encoding]::Default)
    }
    [void]$out.Add([pscustomobject]@{ subject = $m.Subject; received = $rt.ToString('yyyy-MM-ddTHH:mm:ss'); file = $fn; log = $log })
  }
} finally { Remove-Item -Recurse -Force $tmp }
ConvertTo-Json -InputObject @($out) -Depth 3 -Compress
`;

function readMails(): Promise<RawMail[]> {
  const encoded = Buffer.from(PS_SCRIPT, "utf16le").toString("base64");
  return new Promise((resolve, reject) => {
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded],
      { maxBuffer: 128 * 1024 * 1024, timeout: 120_000, windowsHide: true, encoding: "utf8" },
      (err, stdout, stderr) => {
        if (err) {
          // O throw do script vem no stderr como texto do PowerShell; pega só a mensagem.
          const msg = (stderr || err.message).split(/\r?\n/).find((l) => l.trim() && !l.startsWith("No ") && !l.startsWith("At ")) ?? err.message;
          return reject(new Error(msg.trim()));
        }
        const text = stdout.trim();
        resolve(text ? (JSON.parse(text) as RawMail[]) : []);
      }
    );
  });
}

const UNIT_GB: Record<string, number> = { KB: 1 / 1024 / 1024, MB: 1 / 1024, GB: 1, TB: 1024 };

function toSec(h: string, m: string, s: string): number {
  return Number(h) * 3600 + Number(m) * 60 + Number(s);
}

/** Lê um log do expdp: tamanho estimado, fim do job, erros relevantes e arquivos .dmp. */
export function parseLog(log: string) {
  const est = /Total estimation using BLOCKS method:\s*([\d.]+)\s*(KB|MB|GB|TB)/i.exec(log);
  const size_gb = est ? Number(est[1]) * UNIT_GB[est[2].toUpperCase()] : null;

  const job = /Job "[^"]*"\."[^"]*" (successfully completed|completed with \d+ error\(s\)|stopped due to fatal error)(?: at (\d{1,2}):(\d{2}):(\d{2}))?/i.exec(log);
  const start = /Production on .*?(\d{1,2}):(\d{2}):(\d{2})\s*$/im.exec(log);
  let duration_sec: number | null = null;
  if (job?.[2] && start) {
    duration_sec = toSec(job[2], job[3], job[4]) - toSec(start[1], start[2], start[3]);
    if (duration_sec < 0) duration_sec += 24 * 3600; // virou a meia-noite
  }

  const errors = [
    ...new Set(
      log
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => /^(ORA|OSD|UDE|LRM)-\d+/.test(l) && !IGNORED_ERRORS.some((c) => l.startsWith(c)))
    ),
  ];

  const dump_files: string[] = [];
  const set = /Dump file set for .* is:\s*\r?\n((?:[ \t]+\S+\r?\n?)+)/i.exec(log);
  if (set) for (const l of set[1].split(/\r?\n/)) if (l.trim()) dump_files.push(l.trim());

  const job_status = job ? job[1] : "não terminou";
  const ok = !!job && !/fatal/i.test(job[1]) && errors.length === 0;
  return { size_gb, duration_sec, job_status, errors, dump_files, ok };
}

function bankOf(subject: string): string {
  return /Datapump\s+(.+?)\s+-/i.exec(subject)?.[1] ?? subject.trim();
}

/** Agrupa por banco e dia, fica com o maior log de cada dia e calcula a situação. */
export function buildRows(mails: RawMail[], now = new Date()): OracleDumpRow[] {
  const byBankDay = new Map<string, Map<string, OracleDump[]>>();
  for (const m of mails) {
    const bank = bankOf(m.subject);
    const day = m.received.slice(0, 10);
    const p = parseLog(m.log);
    const dump: OracleDump = {
      received_at: m.received,
      age_hours: (now.getTime() - new Date(m.received).getTime()) / 3_600_000,
      file_name: m.file,
      discarded: 0,
      ...p,
    };
    if (!m.log) {
      dump.ok = false;
      dump.job_status = "e-mail sem log anexado";
    }
    const days = byBankDay.get(bank) ?? new Map<string, OracleDump[]>();
    days.set(day, [...(days.get(day) ?? []), dump]);
    byBankDay.set(bank, days);
  }

  const rows: OracleDumpRow[] = [];
  for (const [bank, days] of byBankDay) {
    const history = [...days.entries()]
      .sort(([a], [b]) => (a < b ? 1 : -1))
      .map(([, list]) => {
        const best = [...list].sort((a, b) => (b.size_gb ?? -1) - (a.size_gb ?? -1))[0];
        return { ...best, discarded: list.length - 1 };
      });
    const last = history[0] ?? null;

    const issues: { severity: "critical" | "warn"; message: string }[] = [];
    if (!last) {
      issues.push({ severity: "critical", message: "Nenhum export recebido" });
    } else {
      if (!last.ok) {
        const detail = last.errors[0] ?? last.job_status;
        issues.push({ severity: "critical", message: `Export com erro: ${detail}` });
      }
      if (last.age_hours > CRITICAL_AGE_HOURS) {
        issues.push({ severity: "critical", message: `Sem export há ${fmtAge(last.age_hours)}` });
      } else if (last.age_hours > RULES.backup.dailyMaxAgeHours) {
        issues.push({ severity: "warn", message: `Sem export há ${fmtAge(last.age_hours)}` });
      }
    }
    issues.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === "critical" ? -1 : 1));
    rows.push({
      bank,
      last,
      history,
      issues: issues.map((i) => i.message),
      severity: issues[0]?.severity ?? "ok",
      status: issues[0]?.message ?? "OK",
    });
  }
  return rows.sort((a, b) => a.bank.localeCompare(b.bank));
}

const cache: { rows: OracleDumpRow[] | null; ts: number; read_at: string } = { rows: null, ts: 0, read_at: "" };

export async function getOracleDumps(force = false): Promise<{ rows: OracleDumpRow[]; read_at: string; from_cache: boolean }> {
  if (!force && cache.rows && Date.now() - cache.ts < CACHE_TTL_MS) {
    return { rows: cache.rows, read_at: cache.read_at, from_cache: true };
  }
  const rows = buildRows(await readMails());
  cache.rows = rows;
  cache.ts = Date.now();
  cache.read_at = new Date().toISOString();
  return { rows, read_at: cache.read_at, from_cache: false };
}

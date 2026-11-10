import Database from "better-sqlite3";
import path from "node:path";
import fs from "node:fs";
import { summarizeScan, type ScanSummaryMetrics } from "../rules";
import type { ScanResult, ScanSummary } from "../types";

const DB_PATH = process.env.HISTORY_DB_PATH ?? path.join(process.cwd(), "data", "historico.db");
const LIST_LIMIT = 100;

let _db: Database.Database | null = null;

function getDb(): Database.Database {
  if (_db) return _db;

  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  _db = new Database(DB_PATH);
  _db.exec(`
    CREATE TABLE IF NOT EXISTS scans (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      scanned_at TEXT,
      label      TEXT,
      server     TEXT,
      payload    TEXT
    )
  `);
  // Resumo pré-calculado: o gráfico e a comparação liam o payload inteiro de cada varredura.
  const cols = _db.prepare("PRAGMA table_info(scans)").all() as { name: string }[];
  if (!cols.some((c) => c.name === "summary")) {
    _db.exec("ALTER TABLE scans ADD COLUMN summary TEXT");
  }
  return _db;
}

export function saveScan(result: ScanResult, server: string): void {
  const db = getDb();
  db.prepare("INSERT INTO scans (scanned_at, label, server, payload, summary) VALUES (?, ?, ?, ?, ?)").run(
    result.scanned_at,
    result.scanned_at,
    server,
    JSON.stringify(result),
    JSON.stringify(summarizeScan(result))
  );
}

/** Varreduras gravadas antes da coluna `summary` são resumidas na primeira listagem. */
function backfillSummaries(db: Database.Database, ids: number[]): void {
  const read = db.prepare("SELECT payload FROM scans WHERE id = ?");
  const write = db.prepare("UPDATE scans SET summary = ? WHERE id = ?");
  for (const id of ids) {
    const row = read.get(id) as { payload: string } | undefined;
    if (!row) continue;
    try {
      write.run(JSON.stringify(summarizeScan(JSON.parse(row.payload) as ScanResult)), id);
    } catch {
      // payload corrompido: fica sem resumo e o gráfico o ignora
    }
  }
}

export function listScans(): ScanSummary[] {
  const db = getDb();
  const query = db.prepare(
    `SELECT id, scanned_at, label, server, summary FROM scans ORDER BY id DESC LIMIT ${LIST_LIMIT}`
  );
  let rows = query.all() as (Omit<ScanSummary, "summary"> & { summary: string | null })[];
  const missing = rows.filter((r) => r.summary === null).map((r) => r.id);
  if (missing.length) {
    backfillSummaries(db, missing);
    rows = query.all() as typeof rows;
  }
  return rows.map((r) => ({
    ...r,
    summary: r.summary ? (JSON.parse(r.summary) as ScanSummaryMetrics) : null,
  }));
}

export function getScan(id: number): { payload: unknown; label: string } | null {
  const db = getDb();
  const row = db.prepare("SELECT payload, label FROM scans WHERE id = ?").get(id) as
    | { payload: string; label: string }
    | undefined;
  if (!row) return null;
  return { payload: JSON.parse(row.payload), label: row.label };
}

export function updateLabel(id: number, label: string): void {
  const db = getDb();
  db.prepare("UPDATE scans SET label = ? WHERE id = ?").run(label, id);
}

export function deleteScan(id: number): void {
  const db = getDb();
  db.prepare("DELETE FROM scans WHERE id = ?").run(id);
}

import Database from "better-sqlite3";
import path from "node:path";
import fs from "node:fs";

const DB_PATH = process.env.HISTORY_DB_PATH ?? path.join(process.cwd(), "data", "historico.db");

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
  return _db;
}

export interface ScanSummary {
  id: number;
  scanned_at: string;
  label: string;
  server: string;
}

export function saveScan(result: Record<string, unknown>, server: string): void {
  const db = getDb();
  const scannedAt = result.scanned_at as string;
  db.prepare(
    "INSERT INTO scans (scanned_at, label, server, payload) VALUES (?, ?, ?, ?)"
  ).run(scannedAt, scannedAt, server, JSON.stringify(result));
}

export function listScans(): ScanSummary[] {
  const db = getDb();
  return db
    .prepare("SELECT id, scanned_at, label, server FROM scans ORDER BY id DESC LIMIT 100")
    .all() as ScanSummary[];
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

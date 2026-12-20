import initSqlJs, { type Database } from "sql.js";
import wasmUrl from "sql.js/dist/sql-wasm.wasm?url";
import generated from "./generated/data.json";
import { asAnchor } from "./as-anchor.ts";

export interface TableData {
  columns: string[];
  rows: (string | number | null)[][];
}

export interface GeneratedData {
  ddl: string;
  tables: Record<string, TableData>;
}

export const data = generated as unknown as GeneratedData;

let SQL: Awaited<ReturnType<typeof initSqlJs>> | null = null;
let db: Database | null = null;

export async function initDb(): Promise<Database> {
  if (!SQL) {
    SQL = await initSqlJs({ locateFile: () => wasmUrl });
  }
  return buildDb();
}

export function buildDb(): Database {
  if (!SQL) throw new Error("sql.js is not initialized");
  if (db) {
    try {
      db.close();
    } catch {
      // already closed
    }
    db = null;
  }
  db = new SQL.Database();
  db.create_function("as_anchor", asAnchor);
  db.run(data.ddl);
  for (const [table, { columns, rows }] of Object.entries(data.tables)) {
    if (rows.length === 0) continue;
    const placeholders = columns.map(() => "?").join(", ");
    const stmt = db.prepare(
      `INSERT INTO ${table} (${columns.join(", ")}) VALUES (${placeholders})`,
    );
    try {
      for (const row of rows) stmt.run(row);
    } finally {
      stmt.free();
    }
  }
  return db;
}

export interface QueryResult {
  columns: string[];
  values: (string | number | Uint8Array | null)[][];
}

export function runQuery(sql: string): QueryResult[] {
  if (!db) throw new Error("database is not initialized");
  return db.exec(sql);
}

import initSqlJs, { type Database } from "sql.js";
import wasmUrl from "sql.js/dist/sql-wasm.wasm?url";
import generatedData from "./generated/data.json" with { type: "json" };
import generatedMetadata from "./generated/table_metadata.json" with { type: "json" };
import { asAnchor } from "./as-anchor.ts";

export interface ColumnMetadata {
  name: string;
  type: string;
  constraints: string[];
}

export interface TableMetadata {
  columns: ColumnMetadata[];
  tableConstraints: string[];
}

export interface GeneratedTableMetadata {
  ddl: string;
  /** ENUM 型名 → 値リスト */
  types: Record<string, string[]>;
  tables: Record<string, TableMetadata>;
}

/** テーブル名 → 行データ */
export type GeneratedData = Record<string, (string | number | null)[][]>;

export const tableMetadata: GeneratedTableMetadata = generatedMetadata;
export const data: GeneratedData = generatedData;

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
  db.run(tableMetadata.ddl);
  for (const [table, rows] of Object.entries(data)) {
    if (rows.length === 0) continue;
    const columns = tableMetadata.tables[table]?.columns.map((column) => column.name);
    if (columns === undefined) throw new Error(`Unknown table in data: ${table}`);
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

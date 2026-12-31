import initSqlJs, { type Database, type SqlValue } from "sql.js";
import wasmUrl from "sql.js/dist/sql-wasm.wasm?url";
import generatedMetadata from "iyowa-db-gen/table_metadata.json" with { type: "json" };
import dbUrl from "iyowa-db-gen/data.sqlite.gz?url";
import { asAnchor } from "./as-anchor.ts";

interface ColumnMetadata {
  name: string;
  type: string;
  constraints: string[];
}

interface TableMetadata {
  columns: ColumnMetadata[];
  tableConstraints: string[];
  rowCount: number;
}

interface GeneratedTableMetadata {
  /** ENUM 型名 → 値リスト */
  enums: Record<string, string[]>;
  tables: Record<string, TableMetadata>;
}

export const tableMetadata: GeneratedTableMetadata = generatedMetadata;

let SQL: Awaited<ReturnType<typeof initSqlJs>> | null = null;
let dbBytes: Uint8Array | null = null;
let db: Database | null = null;

export async function initDb(): Promise<void> {
  if (!SQL || !dbBytes) {
    const [sql, response] = await Promise.all([
      initSqlJs({ locateFile: () => wasmUrl }),
      fetch(dbUrl),
    ]);
    if (!response.ok || !response.body)
      throw new Error(`Failed to fetch database: ${response.status}`);
    SQL = sql;
    const decompressed = response.body.pipeThrough(new DecompressionStream("gzip"));
    dbBytes = new Uint8Array(await new Response(decompressed).arrayBuffer());
  }
  buildDb();
}

export function buildDb(): void {
  if (!SQL || !dbBytes) throw new Error("sql.js is not initialized");
  if (db) {
    db.close();
    db = null;
  }
  // リセットのたびに生成済み SQLite ファイルから開き直す。
  // sql.js が渡したバッファを変更しても次回に影響しないようコピーを渡す。
  db = new SQL.Database(dbBytes.slice());
  // sql.jsは関数の引数の数で登録するため、2引数版と3引数版の両方を登録する。
  db.create_function("as_anchor", (platform, link) => asAnchor(platform, link));
  db.create_function("as_anchor", asAnchor);
}

export interface QueryResult {
  columns: string[];
  values: SqlValue[][];
}

export function runQuery(sql: string): QueryResult[] {
  if (!db) throw new Error("database is not initialized");
  return db.exec(sql);
}

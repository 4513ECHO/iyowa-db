import type { Value } from "./build_tables.ts";
import type { PreparedTables } from "./generate.ts";

/** テーブルごとの INSERT 文と、その文で挿入する行。 */
interface InsertStatement {
  sql: string;
  rows: Value[][];
}

/**
 * 組み立て済みの行データを、テーブルごとの INSERT 文に分ける。
 * DuckDB と SQLite で共通なのはここまでで、値の変換と実行は各出力先が担う。
 * schema.sql のテーブル順は、参照先が先に来る順になっている。
 */
export function* insertStatements(prepared: PreparedTables): Generator<InsertStatement> {
  for (const [name, metadata] of prepared.tableMetadata) {
    const rows = prepared.tables.get(name);
    if (rows === undefined) throw new Error(`Unknown table: ${name}`);
    if (rows.length === 0) continue;
    const columns = metadata.columns.map((column) => column.name);
    const placeholders = columns.map(() => "?").join(", ");
    yield {
      sql: `INSERT INTO ${name} (${columns.join(", ")}) VALUES (${placeholders})`,
      rows,
    };
  }
}

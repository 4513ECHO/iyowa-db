import { DatabaseSync } from "node:sqlite";
import { gzipSync } from "node:zlib";
import type { Value } from "./build_tables.ts";
import type { TableMetadata } from "./schema.ts";

function toSqliteValue(value: Value): string | number | null {
  if (typeof value === "boolean") return value ? 1 : 0;
  if (value instanceof Temporal.PlainDate) return value.toString();
  return value;
}

/**
 * node:sqlite でメモリ上に DB を組み立て、gzip 済みバイト列を返す。
 * 制約違反（CHECK / UNIQUE / FOREIGN KEY 等）はここで例外になる。
 */
export function buildSqliteGz(options: {
  ddl: string;
  tableMetadata: Map<string, TableMetadata>;
  tables: Map<string, Value[][]>;
}): Uint8Array {
  const { ddl, tableMetadata, tables } = options;
  using db = new DatabaseSync(":memory:");
  db.exec(ddl);
  for (const [name, metadata] of tableMetadata) {
    const outRows = tables.get(name) ?? [];
    if (outRows.length === 0) continue;
    const columns = metadata.columns.map((column) => column.name);
    const placeholders = columns.map(() => "?").join(", ");
    const stmt = db.prepare(`INSERT INTO ${name} (${columns.join(", ")}) VALUES (${placeholders})`);
    for (const row of outRows) stmt.run(...row.map(toSqliteValue));
  }
  return gzipSync(db.serialize(), { level: 9 });
}

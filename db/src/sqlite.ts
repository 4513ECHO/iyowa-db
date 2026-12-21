import { DatabaseSync } from "node:sqlite";
import type { Value } from "./build_tables.ts";
import type { PreparedTables } from "./generate.ts";
import { insertStatements } from "./insert.ts";
import { toSqliteDdl } from "./schema.ts";

function toSqliteValue(value: Value): string | number | null {
  if (typeof value === "boolean") return value ? 1 : 0;
  if (value instanceof Temporal.PlainDate) return value.toString();
  return value;
}

/**
 * 組み立て済みの行データを node:sqlite でメモリ上に書き出し、そのバイト列を返す。
 * 制約違反（CHECK / UNIQUE / FOREIGN KEY 等）はここで例外になる。
 */
export function buildSqlite(prepared: PreparedTables): Uint8Array {
  using db = new DatabaseSync(":memory:");
  db.exec(toSqliteDdl(prepared.schemaText));
  db.exec("BEGIN TRANSACTION;");
  try {
    for (const { sql, rows } of insertStatements(prepared)) {
      const statement = db.prepare(sql);
      for (const row of rows) statement.run(...row.map(toSqliteValue));
    }
    db.exec("COMMIT;");
  } catch (error) {
    try {
      db.exec("ROLLBACK;");
    } catch {
      // ロールバック自体の失敗で、元の例外を隠さない
    }
    throw error;
  }
  return db.serialize();
}

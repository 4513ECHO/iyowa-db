import { DatabaseSync } from "node:sqlite";
import type { Value } from "./build_tables.ts";
import type { PreparedTables } from "./generate.ts";
import { insertStatements } from "./insert.ts";
import { toSqliteDdl } from "./schema.ts";

// StatementSync は Node v26.8.0 から Symbol.dispose を持ち、boolean も
// INTEGER として直接バインドできるが、@types/node の型が追いついていないため、ここで補う
declare module "node:sqlite" {
  interface StatementSync extends Disposable {
    run(...anonymousParameters: (string | number | boolean | null)[]): {
      changes: number | bigint;
      lastInsertRowid: number | bigint;
    };
  }
}

function toSqliteValue(value: Value): string | number | boolean | null {
  if (value instanceof Temporal.PlainDate) return value.toString();
  return value;
}

interface SqliteTransaction extends Disposable {
  commit(): void;
}

/**
 * トランザクションを開始する。`using` で受け、成功したら `commit()` を呼ぶ。
 * 呼ばずにスコープを抜けると、破棄時にロールバックする。
 */
function beginTransaction(db: DatabaseSync): SqliteTransaction {
  db.exec("BEGIN TRANSACTION;");
  let committed = false;
  return {
    commit() {
      db.exec("COMMIT;");
      committed = true;
    },
    [Symbol.dispose]() {
      if (committed) return;
      try {
        db.exec("ROLLBACK;");
      } catch {
        // ロールバック自体の失敗で、元の例外を隠さない
      }
    },
  };
}

/**
 * 組み立て済みの行データを SQLite へ書き出し、そのバイト列を返す。
 * メモリ上に作って serialize するので、途中で失敗しても
 * 生成物は中途半端な状態にならない。
 * 制約違反（CHECK / UNIQUE / FOREIGN KEY 等）はここで例外になる。
 */
export function buildSqlite(prepared: PreparedTables): Uint8Array {
  using db = new DatabaseSync(":memory:");
  db.exec(toSqliteDdl(prepared.schemaText));
  {
    using transaction = beginTransaction(db);
    for (const { sql, rows } of insertStatements(prepared)) {
      using statement = db.prepare(sql);
      for (const row of rows) statement.run(...row.map(toSqliteValue));
    }
    transaction.commit();
  }
  return db.serialize();
}

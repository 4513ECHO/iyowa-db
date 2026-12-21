import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  dateValue,
  DuckDBInstance,
  type DuckDBConnection,
  type DuckDBValue,
} from "@duckdb/node-api";
import type { Value } from "./build_tables.ts";
import type { PreparedTables } from "./generate.ts";
import { insertStatements } from "./insert.ts";
import { createTemporaryDirectory } from "./temporary.ts";

function toDuckdbValue(value: Value): DuckDBValue {
  if (value instanceof Temporal.PlainDate) return dateValue(value);
  return value;
}

interface DuckdbTransaction extends AsyncDisposable {
  commit(): Promise<void>;
}

/**
 * トランザクションを開始する。`await using` で受け、成功したら `commit()` を
 * 呼ぶ。呼ばずにスコープを抜けると、破棄時にロールバックする。
 */
async function beginTransaction(connection: DuckDBConnection): Promise<DuckdbTransaction> {
  await connection.run("BEGIN TRANSACTION;");
  let committed = false;
  return {
    async commit() {
      await connection.run("COMMIT;");
      committed = true;
    },
    async [Symbol.asyncDispose]() {
      if (committed) return;
      // ロールバック自体の失敗で、元の例外を隠さない
      await connection.run("ROLLBACK;").catch(() => undefined);
    },
  };
}

/**
 * 組み立て済みの行データを DuckDB へ書き出し、そのバイト列を返す。
 * ID は行データの組み立て時に採番済みの値を明示して挿入し、SEQUENCE は使わない。
 * 一時ファイルへ書いて成功したときだけ読み戻すので、途中で失敗しても
 * 生成物は中途半端な状態にならない。
 * build_plugin.ts からだけ読み込まれ、web ビルドには入らない。
 */
export async function buildDuckdb(prepared: PreparedTables): Promise<Uint8Array> {
  await using dir = await createTemporaryDirectory("iyowa-duckdb-");
  const duckdbPath = join(dir.path, "iyowa.duckdb");
  {
    using stack = new DisposableStack();
    const instance = stack.adopt(await DuckDBInstance.create(duckdbPath), (instance) =>
      instance.closeSync(),
    );
    const connection = stack.adopt(await instance.connect(), (connection) =>
      connection.closeSync(),
    );

    await connection.run(prepared.schemaText);
    await using transaction = await beginTransaction(connection);
    for (const { sql, rows } of insertStatements(prepared)) {
      using statementStack = new DisposableStack();
      const statement = statementStack.adopt(await connection.prepare(`${sql};`), (statement) =>
        statement.destroySync(),
      );
      for (const row of rows) {
        statement.bind(row.map(toDuckdbValue));
        await statement.run();
      }
    }
    await transaction.commit();
  }
  return await readFile(duckdbPath);
}

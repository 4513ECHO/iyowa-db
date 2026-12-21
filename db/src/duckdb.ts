import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { dateValue, DuckDBInstance, type DuckDBValue } from "@duckdb/node-api";
import type { Value } from "./build_tables.ts";
import type { PreparedTables } from "./generate.ts";
import { insertStatements } from "./insert.ts";
import { createTemporaryDirectory } from "./temporary.ts";

function toDuckdbValue(value: Value): DuckDBValue {
  if (value instanceof Temporal.PlainDate) return dateValue(value);
  return value;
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
  using stack = new DisposableStack();
  const instance = await DuckDBInstance.create(duckdbPath);
  stack.defer(() => instance.closeSync());
  const connection = await instance.connect();
  stack.defer(() => connection.closeSync());

  await connection.run(prepared.schemaText);
  await connection.run("BEGIN TRANSACTION;");
  try {
    for (const { sql, rows } of insertStatements(prepared)) {
      using cleanup = new DisposableStack();
      const statement = await connection.prepare(`${sql};`);
      cleanup.defer(() => statement.destroySync());
      for (const row of rows) {
        statement.bind(row.map(toDuckdbValue));
        await statement.run();
      }
    }
    await connection.run("COMMIT;");
  } catch (error) {
    await connection.run("ROLLBACK;").catch(() => undefined);
    throw error;
  }

  stack.dispose();
  return await readFile(duckdbPath);
}

import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dateValue, DuckDBInstance, type DuckDBValue } from "@duckdb/node-api";
import type { Value } from "./build_tables.ts";
import type { PreparedTables } from "./generate.ts";
import { insertStatements } from "./insert.ts";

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
  const dir = await mkdtemp(join(tmpdir(), "iyowa-duckdb-"));
  try {
    const duckdbPath = join(dir, "iyowa.duckdb");
    using stack = new DisposableStack();
    const instance = await DuckDBInstance.create(duckdbPath);
    stack.defer(() => instance.closeSync());
    const connection = await instance.connect();
    stack.defer(() => connection.closeSync());

    await connection.run(prepared.schemaText);
    await connection.run("BEGIN TRANSACTION;");
    try {
      for (const { sql, rows } of insertStatements(prepared)) {
        const statement = await connection.prepare(`${sql};`);
        try {
          for (const row of rows) {
            statement.bind(row.map(toDuckdbValue));
            await statement.run();
          }
        } finally {
          statement.destroySync();
        }
      }
      await connection.run("COMMIT;");
    } catch (error) {
      await connection.run("ROLLBACK;").catch(() => undefined);
      throw error;
    }

    stack.dispose();
    return await readFile(duckdbPath);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dateValue, DuckDBInstance, type DuckDBValue } from "@duckdb/node-api";
import type { Value } from "./build_tables.ts";
import type { PreparedTables } from "./generate.ts";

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
      // schema.sql のテーブル順は参照先が先に来る順になっている
      for (const [name, metadata] of prepared.tableMetadata) {
        const rows = prepared.tables.get(name) ?? [];
        if (rows.length === 0) continue;
        const columns = metadata.columns.map((column) => column.name);
        const placeholders = columns.map(() => "?").join(", ");
        const statement = await connection.prepare(
          `INSERT INTO ${name} (${columns.join(", ")}) VALUES (${placeholders});`,
        );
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

    console.log(`Inserted ${prepared.tables.get("singer")?.length ?? 0} singers`);
    console.log(`Inserted ${prepared.tables.get("song")?.length ?? 0} songs`);
    console.log(`Inserted ${prepared.tables.get("album")?.length ?? 0} albums`);

    stack.dispose();
    return await readFile(duckdbPath);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

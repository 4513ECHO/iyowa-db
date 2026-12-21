import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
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
 * node:sqlite で DB を組み立て、指定された出力先へ書き出す。
 * 制約違反（CHECK / UNIQUE / FOREIGN KEY 等）はここで例外になる。
 * 失敗時に中途半端なファイルを残さないよう、一時ファイルへ書いてから置き換える。
 */
export async function writeSqlite(options: {
  sqlitePath?: string;
  sqliteGzPath?: string;
  ddl: string;
  tableMetadata: Map<string, TableMetadata>;
  tables: Map<string, Value[][]>;
}): Promise<void> {
  const { sqlitePath, sqliteGzPath, ddl, tableMetadata, tables } = options;
  const outDir = dirname(sqlitePath ?? sqliteGzPath ?? ".");
  await mkdir(outDir, { recursive: true });
  const tmpDbPath = join(outDir, "data.sqlite.tmp");
  const tmpGzPath = sqliteGzPath === undefined ? undefined : `${sqliteGzPath}.tmp`;
  await rm(tmpDbPath, { force: true });
  if (tmpGzPath !== undefined) await rm(tmpGzPath, { force: true });
  try {
    {
      using db = new DatabaseSync(tmpDbPath);
      db.exec(ddl);
      for (const [name, metadata] of tableMetadata) {
        const outRows = tables.get(name) ?? [];
        if (outRows.length === 0) continue;
        const columns = metadata.columns.map((column) => column.name);
        const placeholders = columns.map(() => "?").join(", ");
        const stmt = db.prepare(
          `INSERT INTO ${name} (${columns.join(", ")}) VALUES (${placeholders})`,
        );
        for (const row of outRows) stmt.run(...row.map(toSqliteValue));
      }
    }
    if (tmpGzPath !== undefined && sqliteGzPath !== undefined) {
      await writeFile(tmpGzPath, gzipSync(await readFile(tmpDbPath), { level: 9 }));
      await rename(tmpGzPath, sqliteGzPath);
    }
    if (sqlitePath !== undefined) {
      await rename(tmpDbPath, sqlitePath);
    }
  } catch (error) {
    if (tmpGzPath !== undefined) await rm(tmpGzPath, { force: true });
    throw error;
  } finally {
    await rm(tmpDbPath, { force: true });
  }
}

/**
 * data.yaml + schema.sql から DB を生成する CLI。
 *
 *   node db/prepare.ts [--duckdb <path>] [--sqlite <path>]
 *                      [--sqlite-gz <path>] [--metadata <path>]
 *                      [--data <path>] [--schema <path>]
 *
 * 出力指定が無い場合は現行どおりリポジトリ直下の iyowa.duckdb のみ。
 * 入力の既定はリポジトリ直下の data.yaml / schema.sql（スクリプト位置基準）。
 * 出力パスは cwd 相対で解決する。
 */
import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { buildTables } from "./src/build_tables.ts";
import { loadData } from "./src/data.ts";
import { writeMetadata } from "./src/output_metadata.ts";
import { writeSqlite } from "./src/output_sqlite.ts";
import { extractEnumTypes, extractTableMetadata, toSqliteDdl } from "./src/schema.ts";
import { projectRows } from "./src/validate.ts";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

const { values } = parseArgs({
  options: {
    duckdb: { type: "string" },
    sqlite: { type: "string" },
    "sqlite-gz": { type: "string" },
    metadata: { type: "string" },
    data: { type: "string" },
    schema: { type: "string" },
  },
});

const dataPath = values.data === undefined ? join(repoRoot, "data.yaml") : resolve(values.data);
const schemaPath =
  values.schema === undefined ? join(repoRoot, "schema.sql") : resolve(values.schema);

const hasOutput =
  values.duckdb !== undefined ||
  values.sqlite !== undefined ||
  values["sqlite-gz"] !== undefined ||
  values.metadata !== undefined;
const duckdbPath = hasOutput
  ? values.duckdb === undefined
    ? undefined
    : resolve(values.duckdb)
  : join(repoRoot, "iyowa.duckdb");

if (duckdbPath !== undefined) {
  // DuckDB 依存は --duckdb 指定時のみ読み込む（web ビルドに混入させない）
  const { writeDuckdb } = await import("./src/output_duckdb.ts");
  await writeDuckdb({ duckdbPath, dataPath, schemaPath });
  console.log(`Generated ${duckdbPath}`);
}

if (
  values.sqlite !== undefined ||
  values["sqlite-gz"] !== undefined ||
  values.metadata !== undefined
) {
  const [data, schemaText] = await Promise.all([loadData(dataPath), readFile(schemaPath, "utf8")]);
  const tableMetadata = extractTableMetadata(schemaText);
  const rows = buildTables(data, tableMetadata.keys());
  const { tables, metadataTables } = projectRows(rows, tableMetadata);

  if (values.sqlite !== undefined || values["sqlite-gz"] !== undefined) {
    await writeSqlite({
      ...(values.sqlite === undefined ? {} : { sqlitePath: resolve(values.sqlite) }),
      ...(values["sqlite-gz"] === undefined ? {} : { sqliteGzPath: resolve(values["sqlite-gz"]) }),
      ddl: toSqliteDdl(schemaText),
      tableMetadata,
      tables,
    });
  }
  if (values.metadata !== undefined) {
    await writeMetadata(resolve(values.metadata), extractEnumTypes(schemaText), metadataTables);
  }
  console.log(
    `Generated ${[values.sqlite, values["sqlite-gz"], values.metadata]
      .filter((path) => path !== undefined)
      .join(", ")}: ${rows.get("song")?.length} songs, ` +
      `${rows.get("album")?.length} albums, ${rows.get("singer")?.length} singers`,
  );
}

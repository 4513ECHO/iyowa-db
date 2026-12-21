/**
 * リポジトリ直下の data.yaml + schema.sql から iyowa.duckdb を生成する。
 * web 用の SQLite 生成は Vite plugin（src/plugin.ts）が担う。
 */
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { writeDuckdb } from "./src/output_duckdb.ts";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const duckdbPath = join(repoRoot, "iyowa.duckdb");

await writeDuckdb({
  duckdbPath,
  dataPath: join(repoRoot, "data.yaml"),
  schemaPath: join(repoRoot, "schema.sql"),
});
console.log(`Generated ${duckdbPath}`);

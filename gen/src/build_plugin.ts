import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import type { Plugin } from "vite-plus";
import { buildDuckdb } from "./duckdb.ts";
import { prepareTables } from "./generate.ts";
import { buildSqlite } from "./sqlite.ts";

const entryId = "virtual:iyowa-db-build-entry";
const resolvedEntryId = `\0${entryId}`;

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "../..");
const dataPath = join(repoRoot, "data.yaml");
const schemaPath = join(repoRoot, "schema.sql");

/**
 * data.yaml + schema.sql から iyowa.duckdb と SQLite 一式
 * （data.sqlite / data.sqlite.gz / table_metadata.json）を生成し、
 * build のアセットとして dist/ に出す Vite plugin。
 * 生成物は package.json の exports（iyowa-db-gen/iyowa.duckdb 等）で公開する。
 * どれも同じ行データから作る。
 *
 * Vite の build には入力が要るため、空の仮想モジュールを入力にし、
 * そのチャンクは生成物に残さない。
 */
export function iyowaDbBuild(): Plugin {
  return {
    name: "iyowa-db-build",
    apply: "build",
    config: () => ({
      build: {
        // 生成に失敗したときに旧生成物を残す。生成物は固定名で上書きされる
        emptyOutDir: false,
        rolldownOptions: { input: entryId },
      },
    }),
    resolveId(id) {
      return id === entryId ? resolvedEntryId : null;
    },
    load(id) {
      if (id !== resolvedEntryId) return;
      this.addWatchFile(dataPath);
      this.addWatchFile(schemaPath);
      return "export {};";
    },
    async generateBundle(_options, bundle) {
      for (const fileName of Object.keys(bundle)) {
        delete bundle[fileName];
      }
      const prepared = await prepareTables(dataPath, schemaPath);
      const sqlite = buildSqlite(prepared);
      const duckdb = await buildDuckdb(prepared);
      console.log(`Inserted ${prepared.tables.get("singer")?.length ?? 0} singers`);
      console.log(`Inserted ${prepared.tables.get("song")?.length ?? 0} songs`);
      console.log(`Inserted ${prepared.tables.get("album")?.length ?? 0} albums`);
      this.emitFile({ type: "asset", fileName: "data.sqlite", source: sqlite });
      this.emitFile({
        type: "asset",
        fileName: "data.sqlite.gz",
        source: gzipSync(sqlite, { level: 9 }),
      });
      this.emitFile({
        type: "asset",
        fileName: "table_metadata.json",
        source: `${JSON.stringify(prepared.metadata, null, 2)}\n`,
      });
      this.emitFile({ type: "asset", fileName: "iyowa.duckdb", source: duckdb });
    },
  };
}

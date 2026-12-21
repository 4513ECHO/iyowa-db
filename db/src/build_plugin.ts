import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite-plus";
import { generateDb } from "./generate.ts";

const entryId = "virtual:iyowa-db-build-entry";
const resolvedEntryId = `\0${entryId}`;

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "../..");
const dataPath = join(repoRoot, "data.yaml");
const schemaPath = join(repoRoot, "schema.sql");

/**
 * data.yaml + schema.sql から iyowa.duckdb と SQLite 一式
 * （data.sqlite / data.sqlite.gz / table_metadata.json）を生成し、
 * build のアセットとして dist/ に出す Vite plugin。
 * 生成物は package.json の exports（iyowa-db-db/iyowa.duckdb 等）で公開する。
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
      const { sqlite, sqliteGz, tableMetadata } = await generateDb(dataPath, schemaPath);
      this.emitFile({ type: "asset", fileName: "data.sqlite", source: sqlite });
      this.emitFile({ type: "asset", fileName: "data.sqlite.gz", source: sqliteGz });
      this.emitFile({
        type: "asset",
        fileName: "table_metadata.json",
        source: `${JSON.stringify(tableMetadata, null, 2)}\n`,
      });
      // DuckDB のネイティブモジュールは build のときだけ読み込む
      const { writeDuckdb } = await import("./output_duckdb.ts");
      const dir = await mkdtemp(join(tmpdir(), "iyowa-duckdb-"));
      try {
        const duckdbPath = join(dir, "iyowa.duckdb");
        await writeDuckdb({ duckdbPath, dataPath, schemaPath });
        this.emitFile({
          type: "asset",
          fileName: "iyowa.duckdb",
          source: await readFile(duckdbPath),
        });
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
  };
}

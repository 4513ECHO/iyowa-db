import "./virtual.d.ts";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite-plus";
import { generateDb, type GeneratedDb } from "./generate.ts";

export type { GeneratedTableMetadata } from "./generate.ts";

const virtualModuleId = "virtual:iyowa-db";
const resolvedVirtualModuleId = `\0${virtualModuleId}`;
/** dev サーバーで data.sqlite.gz を配信するパス（base の後ろに付く） */
const devDbPath = "_iyowa-db/data.sqlite.gz";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "../..");
const dataPath = join(repoRoot, "data.yaml");
const schemaPath = join(repoRoot, "schema.sql");

/**
 * data.yaml + schema.sql から SQLite (gzip) とテーブルメタデータを生成し、
 * `virtual:iyowa-db` として渡す Vite plugin。
 *
 * build では gzip をアセットとして emit し、その URL を dbUrl にする。
 * dev ではミドルウェアで配信し、data.yaml / schema.sql の変更で
 * 再生成してフルリロードする。
 */
export function iyowaDb(): Plugin {
  let command: "build" | "serve" = "build";
  let base = "/";
  let generated: Promise<GeneratedDb> | undefined;

  function generate(): Promise<GeneratedDb> {
    generated ??= generateDb(dataPath, schemaPath).catch((error: unknown) => {
      generated = undefined;
      throw error;
    });
    return generated;
  }

  return {
    name: "iyowa-db",
    applyToEnvironment: (environment) => environment.name === "client",
    configResolved(config) {
      command = config.command;
      base = config.base;
    },
    resolveId(id) {
      return id === virtualModuleId ? resolvedVirtualModuleId : null;
    },
    async load(id) {
      if (id !== resolvedVirtualModuleId) return;
      this.addWatchFile(dataPath);
      this.addWatchFile(schemaPath);
      const { sqliteGz, tableMetadata } = await generate();
      const dbUrl =
        command === "build"
          ? `import.meta.ROLLDOWN_FILE_URL_${this.emitFile({
              type: "asset",
              name: "data.sqlite.gz",
              source: sqliteGz,
            })}`
          : JSON.stringify(`${base}${devDbPath}`);
      return [
        `export const dbUrl = ${dbUrl};`,
        `export const tableMetadata = ${JSON.stringify(tableMetadata)};`,
      ].join("\n");
    },
    configureServer: {
      order: "pre",
      handler(server) {
        server.watcher.add([dataPath, schemaPath]);
        server.watcher.on("change", (file) => {
          if (file !== dataPath && file !== schemaPath) return;
          generated = undefined;
          for (const environment of Object.values(server.environments)) {
            const mod = environment.moduleGraph.getModuleById(resolvedVirtualModuleId);
            if (mod) environment.moduleGraph.invalidateModule(mod);
          }
          server.ws.send({ type: "full-reload" });
        });
        server.middlewares.use((req, res, next) => {
          if (req.url !== `${base}${devDbPath}`) {
            next();
            return;
          }
          generate().then(
            ({ sqliteGz }) => {
              res.setHeader("Content-Type", "application/gzip");
              res.setHeader("Cache-Control", "no-cache");
              res.end(sqliteGz);
            },
            (error: unknown) => {
              next(error instanceof Error ? error : new Error(String(error)));
            },
          );
        });
      },
    },
  };
}

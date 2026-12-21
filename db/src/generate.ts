import { readFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { buildTables } from "./build_tables.ts";
import { loadData } from "./data.ts";
import { buildSqlite } from "./output_sqlite.ts";
import {
  extractEnumTypes,
  extractTableMetadata,
  toSqliteDdl,
  type TableMetadata,
} from "./schema.ts";
import { projectRows } from "./validate.ts";

export interface GeneratedTableMetadata {
  /** ENUM 型名 → 値リスト */
  types: Record<string, string[]>;
  tables: Record<string, TableMetadata & { rowCount: number }>;
}

export interface GeneratedDb {
  sqlite: Uint8Array;
  sqliteGz: Uint8Array;
  tableMetadata: GeneratedTableMetadata;
}

/** data.yaml + schema.sql から SQLite（無圧縮と gzip）とテーブルメタデータを生成する。 */
export async function generateDb(dataPath: string, schemaPath: string): Promise<GeneratedDb> {
  const [data, schemaText] = await Promise.all([loadData(dataPath), readFile(schemaPath, "utf8")]);
  const tableMetadata = extractTableMetadata(schemaText);
  const rows = buildTables(data, tableMetadata.keys());
  const { tables, metadataTables } = projectRows(rows, tableMetadata);
  const sqlite = buildSqlite({ ddl: toSqliteDdl(schemaText), tableMetadata, tables });
  return {
    sqlite,
    sqliteGz: gzipSync(sqlite, { level: 9 }),
    tableMetadata: {
      types: Object.fromEntries(extractEnumTypes(schemaText)),
      tables: metadataTables,
    },
  };
}

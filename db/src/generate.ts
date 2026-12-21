import { readFile } from "node:fs/promises";
import { buildTables } from "./build_tables.ts";
import { loadData } from "./data.ts";
import { buildSqliteGz } from "./output_sqlite.ts";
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
  sqliteGz: Uint8Array;
  tableMetadata: GeneratedTableMetadata;
}

/** data.yaml + schema.sql から web 用の SQLite (gzip) とテーブルメタデータを生成する。 */
export async function generateDb(dataPath: string, schemaPath: string): Promise<GeneratedDb> {
  const [data, schemaText] = await Promise.all([loadData(dataPath), readFile(schemaPath, "utf8")]);
  const tableMetadata = extractTableMetadata(schemaText);
  const rows = buildTables(data, tableMetadata.keys());
  const { tables, metadataTables } = projectRows(rows, tableMetadata);
  return {
    sqliteGz: buildSqliteGz({ ddl: toSqliteDdl(schemaText), tableMetadata, tables }),
    tableMetadata: {
      types: Object.fromEntries(extractEnumTypes(schemaText)),
      tables: metadataTables,
    },
  };
}

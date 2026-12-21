import { readFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { buildTables, type Value } from "./build_tables.ts";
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

/**
 * 行データの生成結果。schema.sql を解釈した結果と、列順へ射影して検証した行データを持つ。
 * DuckDB / SQLite / メタデータの各アダプタはこれを受け取る。
 */
export interface PreparedTables {
  schemaText: string;
  tableMetadata: Map<string, TableMetadata>;
  /** テーブル名 → schema の列順に射影した行（ID は自前採番済み） */
  tables: Map<string, Value[][]>;
  metadata: GeneratedTableMetadata;
}

/** data.yaml + schema.sql を読み、行データを組み立てる。 */
export async function prepareTables(dataPath: string, schemaPath: string): Promise<PreparedTables> {
  const [data, schemaText] = await Promise.all([loadData(dataPath), readFile(schemaPath, "utf8")]);
  const tableMetadata = extractTableMetadata(schemaText);
  const rows = buildTables(data, tableMetadata.keys());
  const { tables, metadataTables } = projectRows(rows, tableMetadata);
  return {
    schemaText,
    tableMetadata,
    tables,
    metadata: {
      types: Object.fromEntries(extractEnumTypes(schemaText)),
      tables: metadataTables,
    },
  };
}

/** 組み立て済みの行データから SQLite（無圧縮と gzip）とテーブルメタデータを作る。 */
export function buildSqliteArtifacts(prepared: PreparedTables): GeneratedDb {
  const sqlite = buildSqlite({
    ddl: toSqliteDdl(prepared.schemaText),
    tableMetadata: prepared.tableMetadata,
    tables: prepared.tables,
  });
  return {
    sqlite,
    sqliteGz: gzipSync(sqlite, { level: 9 }),
    tableMetadata: prepared.metadata,
  };
}

/** data.yaml + schema.sql から SQLite（無圧縮と gzip）とテーブルメタデータを生成する。 */
export async function generateDb(dataPath: string, schemaPath: string): Promise<GeneratedDb> {
  return buildSqliteArtifacts(await prepareTables(dataPath, schemaPath));
}

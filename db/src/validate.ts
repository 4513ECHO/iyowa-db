import type { Row, Value } from "./build_tables.ts";
import type { TableMetadata } from "./schema.ts";

export interface Projected {
  /** テーブル名 → schema の列順に射影した行 */
  tables: Map<string, Value[][]>;
  metadataTables: Record<string, TableMetadata & { rowCount: number }>;
}

/**
 * 行を schema の列順へ射影しつつ、schema に無い列名と
 * NOT NULL / PRIMARY KEY 列の書き忘れを例外にする
 * （title_en のような nullable 列は書かなければ NULL になる）。
 */
export function projectRows(
  rows: Map<string, Row[]>,
  tableMetadata: Map<string, TableMetadata>,
): Projected {
  const tables = new Map<string, Value[][]>();
  const metadataTables: Record<string, TableMetadata & { rowCount: number }> = {};
  for (const [name, metadata] of tableMetadata) {
    const tableRows = rows.get(name);
    if (tableRows === undefined) throw new Error(`Unknown table in schema: ${name}`);
    const columnNames = new Set(metadata.columns.values().map((column) => column.name));
    const outRows: Value[][] = [];
    for (const row of tableRows) {
      const unknownKey = Object.keys(row)
        .values()
        .find((key) => !columnNames.has(key));
      if (unknownKey !== undefined) throw new Error(`Unknown column: ${name}.${unknownKey}`);
      const outRow: Value[] = [];
      for (const column of metadata.columns) {
        const value = row[column.name];
        if (value !== undefined) {
          outRow.push(value);
        } else if (
          column.constraints.includes("NOT NULL") ||
          column.constraints.includes("PRIMARY KEY")
        ) {
          throw new Error(`Missing column: ${name}.${column.name}`);
        } else {
          outRow.push(null);
        }
      }
      outRows.push(outRow);
    }
    tables.set(name, outRows);
    metadataTables[name] = { ...metadata, rowCount: outRows.length };
  }
  return { tables, metadataTables };
}

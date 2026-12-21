import { hasLength } from "ts-array-length";

/** schema.sql の CREATE TYPE ... AS ENUM から型名 → 値リストを取り出す。 */
export function extractEnumTypes(schema: string): Map<string, string[]> {
  return new Map(
    schema
      .matchAll(/CREATE TYPE (\w+) AS ENUM \(([^)]*)\);/g)
      .filter((match) => hasLength(match, 3))
      .map(([, name, values]): [string, string[]] => [
        name,
        values
          .matchAll(/'((?:[^']|'')*)'/g)
          .flatMap((value) => (hasLength(value, 2) ? [value[1].replaceAll("''", "'")] : []))
          .toArray(),
      ]),
  );
}

/** DuckDB 用 schema.sql を SQLite で実行できる DDL に変換する。 */
export function toSqliteDdl(schema: string): string {
  const enums = extractEnumTypes(schema);

  const lines: string[] = [];
  for (const rawLine of schema.split("\n")) {
    if (/^\s*CREATE (TYPE|SEQUENCE)\b/.test(rawLine)) continue;
    let line = rawLine.replace(
      /INTEGER PRIMARY KEY DEFAULT nextval\('[^']+'\)/,
      "INTEGER PRIMARY KEY",
    );

    // ENUM / BOOLEAN 列は TEXT / INTEGER + CHECK 制約に置き換える
    const column = line.match(/^(\s*)(\w+)\s+(\w+)(.*)$/);
    if (column && hasLength(column, 5)) {
      const [, indent, name, type, rest] = column;
      const enumValues = enums
        .get(type)
        ?.map((value) => `'${value.replaceAll("'", "''")}'`)
        .join(", ");
      if (enumValues !== undefined) {
        const suffix = rest.replace(/,?\s*(--.*)?$/, "");
        const comma = rest.includes(",") ? "," : "";
        line = `${indent}${name} TEXT${suffix} CHECK (${name} IN (${enumValues}))${comma}`;
      } else if (type === "BOOLEAN") {
        const suffix = rest.replace(/,?\s*(--.*)?$/, "");
        const comma = rest.includes(",") ? "," : "";
        line = `${indent}${name} INTEGER${suffix} CHECK (${name} IN (0, 1))${comma}`;
      }
    }

    lines.push(line.replace(/\bVARCHAR\b/g, "TEXT").replace(/\bDATE\b/g, "TEXT"));
  }
  return (
    lines
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim() + "\n"
  );
}

export interface ColumnMetadata {
  name: string;
  type: string;
  constraints: string[];
}

export interface TableMetadata {
  columns: ColumnMetadata[];
  tableConstraints: string[];
}

/**
 * 元の schema.sql の CREATE TABLE から、列（名前・型・制約）と
 * テーブル制約を取り出す。型表示は SQLite 変換後（DATE → TEXT 等）
 * ではなく元の型名（DATE / BOOLEAN / ENUM 型名等）にする。
 * ページ側のテーブル詳細表示はこの構造化データをそのまま使う。
 */
export function extractTableMetadata(schema: string): Map<string, TableMetadata> {
  const tables = new Map<string, TableMetadata>();
  for (const match of schema.matchAll(/CREATE TABLE (\w+) \(([\s\S]*?)\n\);/g)) {
    if (!hasLength(match, 3)) continue;
    const [, tableName, body] = match;
    const columns: ColumnMetadata[] = [];
    const tableConstraints: string[] = [];
    for (const rawLine of body.split("\n")) {
      // `-- NOT UNIQUE` のようなコメント内の語を制約と誤認しない
      const line = rawLine
        .replace(/\s--.*$/, "")
        .trim()
        .replace(/,$/, "");
      if (line === "") continue;
      if (/^(PRIMARY KEY|UNIQUE|CHECK|FOREIGN KEY)\b/.test(line)) {
        tableConstraints.push(line);
        continue;
      }
      const column = line.match(/^(\w+)\s+(\w+)(.*)$/);
      if (!column || !hasLength(column, 4)) continue;
      const [, name, type, rest] = column;
      const constraints: string[] = [];
      if (/\bPRIMARY KEY\b/.test(rest)) constraints.push("PRIMARY KEY");
      const ref = rest.match(/\bREFERENCES\s+(\w+)\((\w+)\)/);
      if (ref && hasLength(ref, 3)) constraints.push(`FOREIGN KEY → ${ref[1]}(${ref[2]})`);
      if (/\bNOT NULL\b/.test(rest)) constraints.push("NOT NULL");
      if (/\bUNIQUE\b/.test(rest)) constraints.push("UNIQUE");
      const check = rest.match(/\bCHECK\s*(\([\s\S]*\))\s*(--.*)?$/);
      if (check && hasLength(check, 3)) constraints.push(`CHECK ${check[1]}`);
      const def = rest.match(/\bDEFAULT\s+(\S+)/);
      // SEQUENCE の nextval は SQLite 側に無い実装詳細なので表示しない
      if (def && hasLength(def, 2) && !def[1].startsWith("nextval("))
        constraints.push(`DEFAULT ${def[1]}`);
      columns.push({ name, type, constraints });
    }
    tables.set(tableName, { columns, tableConstraints });
  }
  return tables;
}

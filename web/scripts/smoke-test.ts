/**
 * 生成済みデータで sql.js を起動し、to_url と件数を確認するスモークテスト。
 * 先に `pnpm generate` を実行しておくこと。
 */
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import initSqlJs from "sql.js";
import { toUrl } from "../src/to-url.ts";

interface GeneratedData {
  ddl: string;
  tables: Record<string, { columns: string[]; rows: (string | number | null)[][] }>;
}

const here = dirname(fileURLToPath(import.meta.url));
const data = JSON.parse(
  await readFile(join(here, "..", "src", "generated", "data.json"), "utf8"),
) as GeneratedData;

const SQL = await initSqlJs();
const db = new SQL.Database();
db.create_function("to_url", toUrl);
db.run(data.ddl);
for (const [table, { columns, rows }] of Object.entries(data.tables)) {
  if (rows.length === 0) continue;
  const stmt = db.prepare(
    `INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`,
  );
  try {
    for (const row of rows) stmt.run(row);
  } finally {
    stmt.free();
  }
}

function firstRow(sql: string): (string | number | Uint8Array | null)[] {
  const row = db.exec(sql)[0]?.values[0];
  if (row === undefined) throw new Error(`No result row for: ${sql}`);
  return row;
}

const count = (table: string): number => Number(firstRow(`SELECT COUNT(*) FROM ${table}`)[0]);

console.log(`songs=${count("song")} albums=${count("album")} singers=${count("singer")}`);

const cases: [string, string, string][] = [
  ["youtube", "abc123", "https://youtu.be/abc123"],
  ["niconico", "sm123", "https://nico.ms/sm123"],
  ["twitter", "1234567890", "https://x.com/i/status/1234567890"],
  ["booth", "999", "https://booth.pm/ja/items/999"],
  ["piapro", "xyz", "https://piapro.jp/t/xyz"],
];
for (const [platform, id, expectedUrl] of cases) {
  const value = firstRow(`SELECT to_url('${platform}', '${id}')`)[0];
  const parsed = JSON.parse(String(value)) as { url: string; text: string };
  if (parsed.url !== expectedUrl || parsed.text !== id) {
    throw new Error(`to_url(${platform}) mismatch: ${String(value)}`);
  }
}
const unknown = firstRow(
  "SELECT to_url('unknown', 'x'), to_url('youtube', NULL), to_url('youtube', '')",
);
if (unknown.some((v) => v !== null)) {
  throw new Error(`to_url NULL handling mismatch: ${JSON.stringify(unknown)}`);
}
console.log("to_url: ok (5 platforms + NULL handling)");
db.close();

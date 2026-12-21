/**
 * data.yaml + schema.sql から、Web サイト用の JSON を生成する。
 * - src/generated/table_metadata.json: SQLite 用 DDL、ENUM 型の値リスト、
 *   テーブルごとの列（名前・型・制約）とテーブル制約
 * - src/generated/data.json: テーブルごとの行データ
 *
 * ローディング規約はリポジトリ直下の prepare.ts に合わせている:
 * - 曲・アルバムは released 昇順（安定ソート）で ID を振る
 * - 曲タイトル末尾の [word] タグは DB 上のタイトルから除く
 * - work が未指定の曲は同名 work を作り、creator に いよわ を入れる
 * - link は裸の ID（単一値またはリスト）
 * - singer: [] のインスト曲もそのまま登録する
 *
 * prepare.ts との意図的な差異:
 * - person の いよわ を personIdMap に最初から入れる（prepare.ts と同じ結果）。
 * - title_en / song_collaborator は prepare.ts 同様に読み込まない
 *   （title_en は NULL、song_collaborator は空）。
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { hasLength } from "ts-array-length";
import { parse } from "yaml";

interface WorkEntry {
  title: string;
  creator: string[];
}

interface SongEntry {
  title: string;
  work?: string;
  released: string | Date;
  link?: Record<string, string | number | (string | number)[]>;
  singer: string[];
}

interface AlbumEntry {
  title: string;
  type: string;
  released: string | Date;
  is_guest?: boolean;
  link?: Record<string, string | number | (string | number)[]>;
  streaming?: Record<string, string | number>;
  track?: Record<string, string>;
}

interface SingerEntry {
  name: string;
  is_vocaloid: boolean;
}

interface Data {
  work: WorkEntry[];
  song: SongEntry[];
  album: AlbumEntry[];
  singer: SingerEntry[];
}

type Row = (string | number | null)[];

const here = dirname(fileURLToPath(import.meta.url));
const webRoot = join(here, "..");
const repoRoot = join(webRoot, "..");
const dataPath = process.env["IYOWA_DATA_YAML"] ?? join(repoRoot, "data.yaml");
const schemaPath = process.env["IYOWA_SCHEMA_SQL"] ?? join(repoRoot, "schema.sql");
const generatedDir = join(webRoot, "src", "generated");
const dataOutPath = join(generatedDir, "data.json");
const metadataOutPath = join(generatedDir, "table_metadata.json");

function toDateString(value: string | Date): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

/** schema.sql の CREATE TYPE ... AS ENUM から型名 → 値リストを取り出す。 */
function extractEnumTypes(schema: string): Map<string, string[]> {
  const enums = new Map<string, string[]>();
  for (const match of schema.matchAll(/CREATE TYPE (\w+) AS ENUM \(([^)]*)\);/g)) {
    if (!hasLength(match, 3)) continue;
    const [, name, values] = match;
    enums.set(
      name,
      [...values.matchAll(/'((?:[^']|'')*)'/g)].flatMap((value) =>
        hasLength(value, 2) ? [value[1].replaceAll("''", "'")] : [],
      ),
    );
  }
  return enums;
}

/** DuckDB 用 schema.sql を SQLite (sql.js) で実行できる DDL に変換する。 */
function toSqliteDdl(schema: string): string {
  const enums = extractEnumTypes(schema);

  const lines: string[] = [];
  for (const rawLine of schema.split("\n")) {
    let line = rawLine;
    if (/^\s*CREATE TYPE\b/.test(line)) continue;
    if (/^\s*CREATE SEQUENCE\b/.test(line)) continue;

    line = line.replace(/INTEGER PRIMARY KEY DEFAULT nextval\('[^']+'\)/, "INTEGER PRIMARY KEY");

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

    line = line.replace(/\bVARCHAR\b/g, "TEXT").replace(/\bDATE\b/g, "TEXT");
    lines.push(line);
  }
  return (
    lines
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim() + "\n"
  );
}

interface ColumnMetadata {
  name: string;
  type: string;
  constraints: string[];
}

interface TableMetadata {
  columns: ColumnMetadata[];
  tableConstraints: string[];
}

/**
 * 元の schema.sql の CREATE TABLE から、列（名前・型・制約）と
 * テーブル制約を取り出す。型表示は SQLite 変換後（DATE → TEXT 等）
 * ではなく元の型名（DATE / BOOLEAN / ENUM 型名等）にする。
 * ページ側のテーブル詳細表示はこの構造化データをそのまま使う。
 */
function extractTableMetadata(schema: string): Map<string, TableMetadata> {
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
      if (!line) continue;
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

interface Tables {
  work: Row[];
  person: Row[];
  work_creator: Row[];
  song: Row[];
  singer: Row[];
  song_singer: Row[];
  album: Row[];
  track: Row[];
  song_collaborator: Row[];
  song_link: Row[];
  album_link: Row[];
  album_streaming: Row[];
}

function buildTables(data: Data): Tables {
  const tables: Tables = {
    work: [],
    person: [],
    work_creator: [],
    song: [],
    singer: [],
    song_singer: [],
    album: [],
    track: [],
    song_collaborator: [],
    song_link: [],
    album_link: [],
    album_streaming: [],
  };

  // person: いよわ が最初（prepare.ts と同じ）
  const personIdMap = new Map<string, number>();
  const insertPerson = (name: string): number => {
    const existing = personIdMap.get(name);
    if (existing !== undefined) return existing;
    const id = tables.person.length + 1;
    tables.person.push([id, name]);
    personIdMap.set(name, id);
    return id;
  };
  const iyowaId = insertPerson("いよわ");

  const workIdMap = new Map<string, number>();
  const insertWork = (title: string, creators: string[]): number => {
    const id = tables.work.length + 1;
    tables.work.push([id, title, null]);
    workIdMap.set(title, id);
    for (const creator of creators) {
      tables.work_creator.push([id, insertPerson(creator)]);
    }
    return id;
  };
  for (const work of data.work ?? []) {
    insertWork(work.title, work.creator);
  }

  const singerIdMap = new Map<string, number>();
  for (const singer of data.singer ?? []) {
    const id = tables.singer.length + 1;
    tables.singer.push([id, singer.name, singer.is_vocaloid ? 1 : 0]);
    singerIdMap.set(singer.name, id);
  }

  const songIdMap = new Map<string, number>();
  const songs = [...(data.song ?? [])].sort((a, b) =>
    toDateString(a.released).localeCompare(toDateString(b.released)),
  );
  for (const song of songs) {
    const title = song.title.replace(/\[\w+\]$/, "").trim();
    const workTitle = song.work ?? title;
    let workId = workIdMap.get(workTitle);
    if (workId === undefined) {
      workId = insertWork(workTitle, []);
      tables.work_creator.push([workId, iyowaId]);
    }
    const songId = tables.song.length + 1;
    tables.song.push([songId, workId, title, null, toDateString(song.released)]);
    songIdMap.set(song.title, songId);

    for (const singer of song.singer ?? []) {
      const singerId = singerIdMap.get(singer);
      if (singerId === undefined) throw new Error(`Singer not found: ${singer}`);
      tables.song_singer.push([songId, singerId]);
    }
    for (const [platform, urlOrUrls] of Object.entries(song.link ?? {})) {
      for (const url of [urlOrUrls].flat()) {
        tables.song_link.push([songId, platform, String(url)]);
      }
    }
  }

  const albums = [...(data.album ?? [])].sort((a, b) =>
    toDateString(a.released).localeCompare(toDateString(b.released)),
  );
  for (const album of albums) {
    const albumId = tables.album.length + 1;
    tables.album.push([
      albumId,
      album.title,
      null,
      album.type,
      toDateString(album.released),
      album.is_guest ? 1 : 0,
    ]);
    for (const [trackNo, songTitle] of Object.entries(album.track ?? {})) {
      const songId = songIdMap.get(songTitle);
      if (songId === undefined) throw new Error(`Song not found: ${songTitle}`);
      tables.track.push([albumId, songId, Number(trackNo)]);
    }
    for (const [platform, urlOrUrls] of Object.entries(album.link ?? {})) {
      for (const url of [urlOrUrls].flat()) {
        tables.album_link.push([albumId, platform, String(url)]);
      }
    }
    for (const [service, url] of Object.entries(album.streaming ?? {})) {
      tables.album_streaming.push([albumId, service, String(url)]);
    }
  }

  return tables;
}

const [dataText, schemaText] = await Promise.all([
  readFile(dataPath, "utf8"),
  readFile(schemaPath, "utf8"),
]);
const data = parse(dataText) as Data;
const ddl = toSqliteDdl(schemaText);
const enumTypes = Object.fromEntries(extractEnumTypes(schemaText));
const tableMetadata = extractTableMetadata(schemaText);
const rows = buildTables(data);

const metadataTables: Record<string, TableMetadata> = {};
const dataTables: Record<string, Row[]> = {};
const rowsByName = new Map<string, Row[]>(Object.entries(rows));
for (const [name, metadata] of tableMetadata) {
  const tableRows = rowsByName.get(name);
  if (tableRows === undefined) throw new Error(`Unknown table in schema: ${name}`);
  for (const row of tableRows) {
    if (row.length !== metadata.columns.length) {
      throw new Error(
        `Column count mismatch for ${name}: schema has ${metadata.columns.length}, row has ${row.length}`,
      );
    }
  }
  metadataTables[name] = metadata;
  dataTables[name] = tableRows;
}

await mkdir(generatedDir, { recursive: true });
await Promise.all([
  writeFile(
    metadataOutPath,
    JSON.stringify({ ddl, types: enumTypes, tables: metadataTables }) + "\n",
  ),
  writeFile(dataOutPath, JSON.stringify(dataTables) + "\n"),
]);
console.log(
  `Generated ${metadataOutPath} and ${dataOutPath}: ${rows.song.length} songs, ` +
    `${rows.album.length} albums, ${rows.singer.length} singers`,
);

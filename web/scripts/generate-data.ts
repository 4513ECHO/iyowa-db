/**
 * data.yaml + schema.sql から、Web サイト用のデータを生成する。
 * - src/generated/table_metadata.json: ENUM 型の値リスト、
 *   テーブルごとの列（名前・型・制約）・テーブル制約・行数
 * - src/generated/data.sqlite.gz: DDL と行データを入れた SQLite ファイルを
 *   gzip 圧縮したもの（ページ側は DecompressionStream で展開して sql.js で開く）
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
 * - title_en は prepare.ts 同様に読み込まない（NULL になる）。
 */
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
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

/** 行は列名をキーにしたオブジェクト。列順は出力時に schema.sql から決める */
type Row = Record<string, string | number | null>;

const here = dirname(fileURLToPath(import.meta.url));
const webRoot = join(here, "..");
const repoRoot = join(webRoot, "..");
const dataPath = process.env["IYOWA_DATA_YAML"] ?? join(repoRoot, "data.yaml");
const schemaPath = process.env["IYOWA_SCHEMA_SQL"] ?? join(repoRoot, "schema.sql");
const generatedDir = join(webRoot, "src", "generated");
const dataOutPath = join(generatedDir, "data.sqlite.gz");
const metadataOutPath = join(generatedDir, "table_metadata.json");

function toDateString(value: string | Date): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

/** schema.sql の CREATE TYPE ... AS ENUM から型名 → 値リストを取り出す。 */
function extractEnumTypes(schema: string): Map<string, string[]> {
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
function toSqliteDdl(schema: string): string {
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

/**
 * テーブル名 → 行データ。キーは schema.sql 由来のメタデータから作るので、
 * テーブル名の一覧をここに直書きしない（schema との二重管理・残骸防止）。
 * 代わりに table() が名前の存在を実行時に検証する: schema に無い名前を
 * 使えば生成時に例外になり、schema に増えたテーブルは空の行データとして
 * そのまま出力される。行も列名キーで書くので列順に依存せず、schema に
 * 無い列名や NOT NULL 列の書き忘れは出力直前に例外になる（title_en の
 * ような nullable 列は書かなければ NULL になる）。
 */
function buildTables(data: Data, tableNames: IteratorObject<string>): Map<string, Row[]> {
  const tables = new Map<string, Row[]>(tableNames.map((name): [string, Row[]] => [name, []]));
  const table = (name: string): Row[] => {
    const rows = tables.get(name);
    if (rows === undefined) throw new Error(`Unknown table: ${name}`);
    return rows;
  };

  // person: いよわ が最初（prepare.ts と同じ）
  const personIdMap = new Map<string, number>();
  const insertPerson = (name: string): number => {
    const existing = personIdMap.get(name);
    if (existing !== undefined) return existing;
    const id = table("person").length + 1;
    table("person").push({ id, name });
    personIdMap.set(name, id);
    return id;
  };
  const iyowaId = insertPerson("いよわ");

  const workIdMap = new Map<string, number>();
  const insertWork = (title: string, creators: string[]): number => {
    const id = table("work").length + 1;
    table("work").push({ id, title });
    workIdMap.set(title, id);
    for (const creator of creators) {
      table("work_creator").push({ work_id: id, person_id: insertPerson(creator) });
    }
    return id;
  };
  for (const work of data.work ?? []) {
    insertWork(work.title, work.creator);
  }

  const singerIdMap = new Map<string, number>();
  for (const singer of data.singer ?? []) {
    const id = table("singer").length + 1;
    table("singer").push({ id, name: singer.name, is_vocaloid: singer.is_vocaloid ? 1 : 0 });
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
      table("work_creator").push({ work_id: workId, person_id: iyowaId });
    }
    const songId = table("song").length + 1;
    table("song").push({
      id: songId,
      work_id: workId,
      title,
      released: toDateString(song.released),
    });
    songIdMap.set(song.title, songId);

    for (const singer of song.singer ?? []) {
      const singerId = singerIdMap.get(singer);
      if (singerId === undefined) throw new Error(`Singer not found: ${singer}`);
      table("song_singer").push({ song_id: songId, singer_id: singerId });
    }
    for (const [platform, urlOrUrls] of Object.entries(song.link ?? {})) {
      for (const url of [urlOrUrls].flat()) {
        table("song_link").push({ song_id: songId, platform, url: String(url) });
      }
    }
  }

  const albums = [...(data.album ?? [])].sort((a, b) =>
    toDateString(a.released).localeCompare(toDateString(b.released)),
  );
  for (const album of albums) {
    const albumId = table("album").length + 1;
    table("album").push({
      id: albumId,
      title: album.title,
      type: album.type,
      released: toDateString(album.released),
      is_guest: album.is_guest ? 1 : 0,
    });
    for (const [trackNo, songTitle] of Object.entries(album.track ?? {})) {
      const songId = songIdMap.get(songTitle);
      if (songId === undefined) throw new Error(`Song not found: ${songTitle}`);
      table("track").push({ album_id: albumId, song_id: songId, track_no: Number(trackNo) });
    }
    for (const [platform, urlOrUrls] of Object.entries(album.link ?? {})) {
      for (const url of [urlOrUrls].flat()) {
        table("album_link").push({ album_id: albumId, platform, url: String(url) });
      }
    }
    for (const [service, url] of Object.entries(album.streaming ?? {})) {
      table("album_streaming").push({ album_id: albumId, service, url: String(url) });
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
const rows = buildTables(data, tableMetadata.keys());

const metadataTables: Record<string, TableMetadata & { rowCount: number }> = {};
const dataTables: Record<string, (string | number | null)[][]> = {};
for (const [name, metadata] of tableMetadata) {
  const tableRows = rows.get(name);
  if (tableRows === undefined) throw new Error(`Unknown table in schema: ${name}`);
  const columnNames = new Set(metadata.columns.values().map((column) => column.name));
  const outRows: (string | number | null)[][] = [];
  for (const row of tableRows) {
    const unknownKey = Object.keys(row)
      .values()
      .find((key) => !columnNames.has(key));
    if (unknownKey !== undefined) throw new Error(`Unknown column: ${name}.${unknownKey}`);
    const outRow: (string | number | null)[] = [];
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
  dataTables[name] = outRows;
  metadataTables[name] = { ...metadata, rowCount: outRows.length };
}

/* node:sqlite で DB を組み立て、gzip 圧縮して書き出す。
   制約違反（CHECK / UNIQUE / FOREIGN KEY 等）はここで例外になる。
   失敗時に中途半端なファイルを残さないよう、一時ファイルへ書いてから置き換える。 */
await mkdir(generatedDir, { recursive: true });
const tmpDbPath = join(generatedDir, "data.sqlite.tmp");
const tmpOutPath = `${dataOutPath}.tmp`;
await Promise.all([rm(tmpDbPath, { force: true }), rm(tmpOutPath, { force: true })]);
try {
  const db = new DatabaseSync(tmpDbPath);
  try {
    db.exec("PRAGMA foreign_keys = ON;");
    db.exec(ddl);
    for (const [name, metadata] of tableMetadata) {
      const outRows = dataTables[name] ?? [];
      if (outRows.length === 0) continue;
      const columns = metadata.columns.map((column) => column.name);
      const placeholders = columns.map(() => "?").join(", ");
      const stmt = db.prepare(
        `INSERT INTO ${name} (${columns.join(", ")}) VALUES (${placeholders})`,
      );
      for (const row of outRows) stmt.run(...row);
    }
  } finally {
    db.close();
  }
  await writeFile(tmpOutPath, gzipSync(await readFile(tmpDbPath), { level: 9 }));
  await Promise.all([
    writeFile(metadataOutPath, JSON.stringify({ types: enumTypes, tables: metadataTables }) + "\n"),
    rename(tmpOutPath, dataOutPath),
    // 旧形式の生成物が残っていると紛らわしいので消す
    rm(join(generatedDir, "data.sqlite"), { force: true }),
  ]);
} catch (error) {
  await rm(tmpOutPath, { force: true });
  throw error;
} finally {
  await rm(tmpDbPath, { force: true });
}
console.log(
  `Generated ${metadataOutPath} and ${dataOutPath}: ${rows.get("song")?.length} songs, ` +
    `${rows.get("album")?.length} albums, ${rows.get("singer")?.length} singers`,
);

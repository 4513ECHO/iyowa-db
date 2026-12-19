/**
 * data.yaml + schema.sql から、Web サイト用の JSON を生成する。
 *
 * ローディング規約はリポジトリ直下の prepare.ts に合わせている:
 * - 曲・アルバムは released 昇順（安定ソート）で ID を振る
 * - 曲タイトル末尾の [word] タグは DB 上のタイトルから除く
 * - work が未指定の曲は同名 work を作り、creator に いよわ を入れる
 * - link は裸の ID（単一値またはリスト）
 * - singer: [] のインスト曲もそのまま登録する
 *
 * prepare.ts との意図的な差異:
 * - person の いよわ を personIdMap に最初から入れる。prepare.ts は
 *   creator に いよわ を含む work で一意制約違反になる既知の問題があり、
 *   ここでは意図した行が入るようにしている。
 * - title_en / song_collaborator は prepare.ts 同様に読み込まない
 *   （title_en は NULL、song_collaborator は空）。
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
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
const dataPath = process.env.IYOWA_DATA_YAML ?? join(repoRoot, "data.yaml");
const schemaPath = process.env.IYOWA_SCHEMA_SQL ?? join(repoRoot, "schema.sql");
const outPath = join(webRoot, "src", "generated", "data.json");

function toDateString(value: string | Date): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

/** DuckDB 用 schema.sql を SQLite (sql.js) で実行できる DDL に変換する。 */
function toSqliteDdl(schema: string): string {
  const enums = new Map<string, string>();
  for (const match of schema.matchAll(/CREATE TYPE (\w+) AS ENUM \(([^)]*)\);/g)) {
    enums.set(match[1], match[2]);
  }

  const lines: string[] = [];
  for (const rawLine of schema.split("\n")) {
    let line = rawLine;
    if (/^\s*CREATE TYPE\b/.test(line)) continue;
    if (/^\s*CREATE SEQUENCE\b/.test(line)) continue;

    line = line.replace(/INTEGER PRIMARY KEY DEFAULT nextval\('[^']+'\)/, "INTEGER PRIMARY KEY");

    // ENUM / BOOLEAN 列は TEXT / INTEGER + CHECK 制約に置き換える
    const column = line.match(/^(\s*)(\w+)\s+(\w+)(.*)$/);
    if (column) {
      const [, indent, name, type, rest] = column;
      const enumValues = enums.get(type);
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

/** schema.sql の CREATE TABLE から列名の順序を取り出す。 */
function tableColumns(schema: string): Map<string, string[]> {
  const tables = new Map<string, string[]>();
  for (const match of schema.matchAll(/CREATE TABLE (\w+) \(([\s\S]*?)\n\);/g)) {
    const columns: string[] = [];
    for (const line of match[2].split("\n")) {
      const column = line.match(/^\s{2}(\w+)\s+\w+/);
      if (column && !/^(PRIMARY|UNIQUE|CHECK|FOREIGN|CONSTRAINT)$/.test(column[1])) {
        columns.push(column[1]);
      }
    }
    tables.set(match[1], columns);
  }
  return tables;
}

function buildTables(data: Data): Record<string, Row[]> {
  const tables: Record<string, Row[]> = {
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
    tables.album.push([albumId, album.title, null, album.type, toDateString(album.released)]);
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
const columns = tableColumns(schemaText);
const rows = buildTables(data);

const tables: Record<string, { columns: string[]; rows: Row[] }> = {};
for (const [name, cols] of columns) {
  const tableRows = rows[name];
  if (tableRows === undefined) throw new Error(`Unknown table in schema: ${name}`);
  for (const row of tableRows) {
    if (row.length !== cols.length) {
      throw new Error(
        `Column count mismatch for ${name}: schema has ${cols.length}, row has ${row.length}`,
      );
    }
  }
  tables[name] = { columns: cols, rows: tableRows };
}

await mkdir(dirname(outPath), { recursive: true });
await writeFile(outPath, JSON.stringify({ ddl, tables }) + "\n");
console.log(
  `Generated ${outPath}: ${tables.song.rows.length} songs, ` +
    `${tables.album.rows.length} albums, ${tables.singer.rows.length} singers`,
);

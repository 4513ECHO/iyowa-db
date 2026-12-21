import { compareAsc } from "vremel";
import type { Data } from "./data.ts";

/** 行は列名をキーにしたオブジェクト。列順は出力時に schema.sql から決める */
export type Value = string | number | boolean | Temporal.PlainDate | null;
export type Row = Record<string, Value>;

/**
 * テーブル名 → 行データ。キーは schema.sql 由来のメタデータから作るので、
 * テーブル名の一覧をここに直書きしない（schema との二重管理・残骸防止）。
 * 代わりに table() が名前の存在を実行時に検証する。schema に無い名前を
 * 使えば生成時に例外になり、schema に増えたテーブルは空の行データとして
 * そのまま出力される。行も列名キーで書くので列順に依存せず、schema に
 * 無い列名や NOT NULL 列の書き忘れは出力直前に例外になる（title_en の
 * ような nullable 列は書かなければ NULL になる）。
 */
// 末尾の [tag] は表示用の目印なので、曲名からは外す
function stripTag(title: string): string {
  return title.replace(/\[\w+\]$/, "").trim();
}

export function buildTables(data: Data, tableNames: IteratorObject<string>): Map<string, Row[]> {
  const tables = new Map<string, Row[]>(tableNames.map((name): [string, Row[]] => [name, []]));
  const table = (name: string): Row[] => {
    const rows = tables.get(name);
    if (rows === undefined) throw new Error(`Unknown table: ${name}`);
    return rows;
  };

  // person: いよわ が最初（DuckDB 出力と同じ）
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
  for (const work of data.work) {
    insertWork(work.title, work.creator);
  }

  const singerIdMap = new Map<string, number>();
  for (const singer of data.singer) {
    const id = table("singer").length + 1;
    table("singer").push({ id, name: singer.name, is_vocaloid: singer.is_vocaloid });
    singerIdMap.set(singer.name, id);
  }

  const songIdMap = new Map<string, number>();
  const songs = data.song.toSorted((a, b) => compareAsc(a.released, b.released));
  // work の指定先がまだ処理していない曲の曲名の場合がある
  // （ピース (TV size) がピースより先に出たように、別バージョンが先行する）
  const knownTitles = new Set(songs.map((song) => stripTag(song.title)));
  for (const song of songs) {
    const title = stripTag(song.title);
    const workTitle = song.work ?? title;
    let workId = workIdMap.get(workTitle);
    if (workId === undefined) {
      // work を指定した曲は既存の work か他の曲を指すので、どちらにも
      // 見つからなければ打ち間違いの可能性が高い
      if (song.work !== undefined && !knownTitles.has(song.work)) {
        throw new Error(`Work not found: ${song.work} (song: ${song.title})`);
      }
      workId = insertWork(workTitle, []);
      table("work_creator").push({ work_id: workId, person_id: iyowaId });
    }
    const songId = table("song").length + 1;
    table("song").push({
      id: songId,
      work_id: workId,
      title,
      released: song.released,
    });
    songIdMap.set(song.title, songId);

    for (const singer of song.singer) {
      const singerId = singerIdMap.get(singer);
      if (singerId === undefined) throw new Error(`Singer not found: ${singer}`);
      table("song_singer").push({ song_id: songId, singer_id: singerId });
    }
    for (const [platform, urlOrUrls] of Object.entries(song.link ?? {})) {
      for (const url of [urlOrUrls].flat()) {
        table("song_link").push({ song_id: songId, platform, url });
      }
    }
  }

  const albums = data.album.toSorted((a, b) => compareAsc(a.released, b.released));
  for (const album of albums) {
    const albumId = table("album").length + 1;
    table("album").push({
      id: albumId,
      title: album.title,
      type: album.type,
      released: album.released,
      is_guest: album.is_guest ?? false,
    });
    for (const [trackNo, songTitle] of Object.entries(album.track ?? {})) {
      const songId = songIdMap.get(songTitle);
      if (songId === undefined) throw new Error(`Song not found: ${songTitle}`);
      table("track").push({ album_id: albumId, song_id: songId, track_no: Number(trackNo) });
    }
    for (const [platform, urlOrUrls] of Object.entries(album.link ?? {})) {
      for (const url of [urlOrUrls].flat()) {
        table("album_link").push({ album_id: albumId, platform, url });
      }
    }
    for (const [service, url] of Object.entries(album.streaming ?? {})) {
      table("album_streaming").push({ album_id: albumId, service, url });
    }
  }

  return tables;
}

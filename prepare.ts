import { parse } from "@std/yaml";
import {
  dateValue,
  type DuckDBAppender,
  type DuckDBConnection,
  DuckDBInstance,
} from "@duckdb/node-api";
import { compareAsc } from "@fabon/vremel";

interface Work {
  title: string;
  creator: string[];
}

interface Song {
  title: string;
  work?: string;
  released: Temporal.PlainDate;
  link?: Record<string, string | string[]>;
  singer: string[];
}

interface Album {
  title: string;
  type: "single" | "ep" | "full" | "compilation";
  is_guest?: boolean;
  released: Temporal.PlainDate;
  link?: Record<string, string | string[]>;
  streaming?: Record<string, string>;
  track: Record<number, string>;
}

interface Singer {
  name: string;
  is_vocaloid: boolean;
}

type Data = {
  work: Work[];
  song: Song[];
  album: Album[];
  singer: Singer[];
};

function normalizeDate<T extends Record<PropertyKey, unknown>>(obj: T): void {
  for (const [key, value] of Object.entries(obj)) {
    if (value instanceof Date) {
      (obj as Record<PropertyKey, unknown>)[key] = value.toTemporalInstant()
        .toZonedDateTimeISO("UTC").toPlainDate();
    } else if (typeof value === "object" && value !== null) {
      normalizeDate(value as Record<PropertyKey, unknown>);
    } else if (Array.isArray(value)) {
      value.forEach((item) => {
        if (typeof item === "object" && item !== null) {
          normalizeDate(item);
        }
      });
    }
  }
}

async function returningId(
  connection: DuckDBConnection,
  ...params: Parameters<DuckDBConnection["runAndReadAll"]>
): Promise<number> {
  const result = await connection.runAndReadAll(...params);
  return result.getRows()[0][0] as number;
}

async function getOrInsertId(
  connection: DuckDBConnection,
  idMap: Map<string, number>,
  table: string,
  column: string,
  key: string,
  onInsert?: (id: number) => Promise<void>,
): Promise<number> {
  const id = idMap.get(key);
  if (id) return id;
  const newId = await returningId(
    connection,
    `INSERT INTO ${table} (${column}) VALUES (?) RETURNING id;`,
    [key],
  );
  await onInsert?.(newId);
  idMap.set(key, newId);
  return newId;
}

async function createAppender(
  connection: DuckDBConnection,
  ...params: Parameters<DuckDBConnection["createAppender"]>
): Promise<DuckDBAppender & Disposable> {
  const appender = await connection.createAppender(...params);
  return Object.assign(appender, {
    [Symbol.dispose]() {
      appender.closeSync();
    },
  });
}

await Deno.remove("./iyowa.duckdb").catch(() => {});
const data = parse(await Deno.readTextFile("./data.yaml")) as Data;
normalizeDate(data);

using stack = new DisposableStack();
const instance = await DuckDBInstance.create("iyowa.duckdb");
stack.defer(() => instance.closeSync());
const connection = await instance.connect();
stack.defer(() => connection.closeSync());

await connection.run(await Deno.readTextFile("./schema.sql"));

const personIdMap = new Map<string, number>();
const iyowaId = await returningId(
  connection,
  "INSERT INTO person (name) VALUES (?) RETURNING id;",
  ["いよわ"],
);
personIdMap.set("いよわ", iyowaId);

// TODO: Lazy inserting works so that original works have time-ordered ID based on when the remix was released.
const workIdMap = new Map<string, number>();
using workCreatorAppender = await createAppender(connection, "work_creator");
for (const work of data.work) {
  const workId = await returningId(
    connection,
    "INSERT INTO work (title) VALUES (?) RETURNING id;",
    [work.title],
  );
  workIdMap.set(work.title, workId);
  for (const creator of work.creator) {
    const personId = await getOrInsertId(
      connection,
      personIdMap,
      "person",
      "name",
      creator,
    );
    workCreatorAppender.appendInteger(workId);
    workCreatorAppender.appendInteger(personId);
    workCreatorAppender.endRow();
  }
}

const singerIdMap = new Map<string, number>();
for (const singer of data.singer) {
  const singerId = await returningId(
    connection,
    "INSERT INTO singer (name, is_vocaloid) VALUES (?, ?) RETURNING id;",
    [singer.name, singer.is_vocaloid],
  );
  singerIdMap.set(singer.name, singerId);
}
console.log(`Inserted ${singerIdMap.size} singers`);

const songIdMap = new Map<string, number>();
using songSingerAppender = await createAppender(connection, "song_singer");
using songLinkAppender = await createAppender(connection, "song_link");
for (
  const song of data.song
    .toSorted((a, b) => compareAsc(a.released, b.released))
) {
  // Remove tag only for distinction in YAML
  const title = song.title.replace(/\[\w+\]$/, "").trim();

  const workId = await getOrInsertId(
    connection,
    workIdMap,
    "work",
    "title",
    song.work ?? title,
    async (workId) => {
      await connection.run(
        "INSERT INTO work_creator (work_id, person_id) VALUES (?, ?);",
        [workId, iyowaId],
      );
    },
  );

  const songId = await returningId(
    connection,
    "INSERT INTO song (work_id, title, released) VALUES (?, ?, ?) RETURNING id;",
    [workId!, title, dateValue(song.released)],
  );
  songIdMap.set(song.title, songId);

  for (const singer of song.singer) {
    songSingerAppender.appendInteger(songId);
    const singerId = singerIdMap.get(singer);
    if (!singerId) {
      throw new Error(`Singer not found: ${singer}`);
    }
    songSingerAppender.appendInteger(singerId);
    songSingerAppender.endRow();
  }
  for (const [platform, urlOrUrls] of Object.entries(song.link ?? {})) {
    for (const url of [urlOrUrls].flat()) {
      songLinkAppender.appendInteger(songId);
      songLinkAppender.appendVarchar(platform);
      songLinkAppender.appendVarchar(url);
      songLinkAppender.endRow();
    }
  }
}
console.log(`Inserted ${songIdMap.size} songs`);

const albumIdMap = new Map<string, number>();
using trackAppender = await createAppender(connection, "track");
using albumLinkAppender = await createAppender(connection, "album_link");
using streamingAppender = await createAppender(connection, "album_streaming");
for (
  const album of data.album
    .toSorted((a, b) => compareAsc(a.released, b.released))
) {
  const albumId = await returningId(
    connection,
    "INSERT INTO album (title, type, released, is_guest) VALUES (?, ?, ?, ?) RETURNING id;",
    [
      album.title,
      album.type,
      dateValue(album.released),
      album.is_guest ?? false,
    ],
  );
  albumIdMap.set(album.title, albumId);
  for (const [trackNo, songTitle] of Object.entries(album.track ?? {})) {
    trackAppender.appendInteger(albumId);
    const songId = songIdMap.get(songTitle);
    if (!songId) {
      throw new Error(`Song not found: ${songTitle}`);
    }
    trackAppender.appendInteger(songId);
    trackAppender.appendInteger(Number(trackNo));
    trackAppender.endRow();
  }
  for (const [platform, urlOrUrls] of Object.entries(album.link ?? {})) {
    for (const url of [urlOrUrls].flat()) {
      albumLinkAppender.appendInteger(albumId);
      albumLinkAppender.appendVarchar(platform);
      albumLinkAppender.appendVarchar(url);
      albumLinkAppender.endRow();
    }
  }
  for (const [service, url] of Object.entries(album.streaming ?? {})) {
    streamingAppender.appendInteger(albumId);
    streamingAppender.appendVarchar(service);
    streamingAppender.appendVarchar(url);
    streamingAppender.endRow();
  }
}
console.log(`Inserted ${albumIdMap.size} albums`);

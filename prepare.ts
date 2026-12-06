import { parse } from "@std/yaml";
import { dateValue, DuckDBInstance } from "@duckdb/node-api";
import { compareAsc } from "@fabon/vremel";

interface Song {
  title: string;
  work?: string;
  released: Temporal.PlainDate;
  link?: Record<string, string>;
  singer: string[];
}

interface Album {
  title: string;
  type: "single" | "full" | "compilation";
  released: Temporal.PlainDate;
  link?: Record<string, string>;
  streaming?: Record<string, string>;
  track: Record<number, string>;
}

interface Singer {
  name: string;
  is_vocaloid: boolean;
}

type Data = {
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

await Deno.remove("./iyowa.duckdb").catch(() => {});
const data = parse(await Deno.readTextFile("./data.yaml")) as Data;
normalizeDate(data);

using stack = new DisposableStack();
const instance = await DuckDBInstance.create("iyowa.duckdb");
stack.defer(() => instance.closeSync());
const connection = await instance.connect();
stack.defer(() => connection.closeSync());

await connection.run(await Deno.readTextFile("./schema.sql"));

// TODO: Insert into work/work_creator/song_collaborator tables
await connection.run("INSERT INTO person (name) VALUES (?);", ["いよわ"]);

const singerIdMap = new Map<string, number>();
for (const singer of data.singer) {
  const singerId = await connection.runAndReadAll(
    "INSERT INTO singer (name, is_vocaloid) VALUES (?, ?) RETURNING id;",
    [singer.name, singer.is_vocaloid],
  ).then((result) => result.getRows()[0][0] as number);
  singerIdMap.set(singer.name, singerId);
}
console.log(`Inserted ${singerIdMap.size} singers`);

const songIdMap = new Map<string, number>();
const workIdMap = new Map<string, number>();
const songSingerAppender = await connection.createAppender("song_singer");
for (
  const song of data.song
    .toSorted((a, b) => compareAsc(a.released, b.released))
) {
  // Remove tag only for distinction in YAML
  const title = song.title.replace(/\[\w+\]$/, "").trim();

  let workId = workIdMap.get(song.work ?? title);
  if (!workId) {
    workId = await connection.runAndReadAll(
      "INSERT INTO work (title) VALUES (?) RETURNING id;",
      [song.work ?? title],
    ).then((result) => result.getRows()[0][0] as number);
    // Hacky insertion until remix is added
    await connection.run(
      "INSERT INTO work_creator (work_id, person_id) VALUES (?, ?);",
      [workId!, 1],
    );
    workIdMap.set(song.work ?? title, workId!);
  }

  const songId = await connection.runAndReadAll(
    "INSERT INTO song (work_id, title, released) VALUES (?, ?, ?) RETURNING id;",
    [workId!, title, dateValue(song.released)],
  ).then((result) => result.getRows()[0][0] as number);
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
  for (const [platform, url] of Object.entries(song.link ?? {})) {
    await connection.run(
      "INSERT INTO song_link (song_id, platform, url) VALUES (?, ?, ?);",
      [songId, platform, url],
    );
  }
}
songSingerAppender.flushSync();
console.log(`Inserted ${songIdMap.size} songs`);

const albumIdMap = new Map<string, number>();
const trackAppender = await connection.createAppender("track");
for (
  const album of data.album
    .toSorted((a, b) => compareAsc(a.released, b.released))
) {
  const albumId = await connection.runAndReadAll(
    "INSERT INTO album (title, type, released) VALUES (?, ?, ?) RETURNING id;",
    [album.title, album.type, dateValue(album.released)],
  ).then((result) => result.getRows()[0][0] as number);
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
  for (const [platform, url] of Object.entries(album.link ?? {})) {
    await connection.run(
      "INSERT INTO album_link (album_id, platform, url) VALUES (?, ?, ?);",
      [albumId, platform, url],
    );
  }
  for (const [service, url] of Object.entries(album.streaming ?? {})) {
    await connection.run(
      "INSERT INTO album_streaming (album_id, service, url) VALUES (?, ?, ?);",
      [albumId, service, url],
    );
  }
}
trackAppender.flushSync();
console.log(`Inserted ${albumIdMap.size} albums`);

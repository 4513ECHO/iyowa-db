import { readFile } from "node:fs/promises";
import { parse } from "yaml";

export interface Work {
  title: string;
  creator: string[];
}

export interface Song {
  title: string;
  work?: string;
  released: Temporal.PlainDate;
  link?: Record<string, string | string[]>;
  singer: string[];
}

export interface Album {
  title: string;
  type: "single" | "ep" | "full" | "compilation";
  is_guest?: boolean;
  released: Temporal.PlainDate;
  link?: Record<string, string | string[]>;
  streaming?: Record<string, string>;
  track: Record<number, string>;
}

export interface Singer {
  name: string;
  is_vocaloid: boolean;
}

export interface Data {
  work: Work[];
  song: Song[];
  album: Album[];
  singer: Singer[];
}

type WithStringReleased<T extends { released: Temporal.PlainDate }> = Omit<T, "released"> & {
  released: string;
};

type RawData = Omit<Data, "song" | "album"> & {
  song: WithStringReleased<Song>[];
  album: WithStringReleased<Album>[];
};

export async function loadData(dataPath: string): Promise<Data> {
  const rawData = parse(await readFile(dataPath, "utf8")) as RawData;
  return {
    ...rawData,
    song: rawData.song.map((song) => ({
      ...song,
      released: Temporal.PlainDate.from(song.released),
    })),
    album: rawData.album.map((album) => ({
      ...album,
      released: Temporal.PlainDate.from(album.released),
    })),
  };
}

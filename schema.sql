CREATE TYPE album_type AS ENUM ('full', 'single', 'compilation');
CREATE TYPE platform AS ENUM ('youtube', 'niconico', 'twitter');
CREATE TYPE streaming_service AS ENUM ('linkcore', 'spotify', 'apple_music');

CREATE SEQUENCE song_id;
CREATE TABLE song (
  id       INTEGER PRIMARY KEY DEFAULT nextval('song_id'),
  title    VARCHAR NOT NULL,
  title_en VARCHAR,
  released DATE NOT NULL
);

CREATE SEQUENCE singer_id;
CREATE TABLE singer (
  id          INTEGER PRIMARY KEY DEFAULT nextval('singer_id'),
  name        VARCHAR NOT NULL UNIQUE,
  is_vocaloid BOOLEAN NOT NULL
);

CREATE TABLE song_singer (
  song_id   INTEGER NOT NULL REFERENCES song(id),
  singer_id INTEGER NOT NULL REFERENCES singer(id),
  PRIMARY KEY (song_id, singer_id)
);

CREATE SEQUENCE album_id;
CREATE TABLE album (
  id       INTEGER PRIMARY KEY DEFAULT nextval('album_id'),
  title    VARCHAR NOT NULL,
  title_en VARCHAR,
  type     album_type NOT NULL,
  released DATE NOT NULL
);

CREATE TABLE track (
  album_id INTEGER NOT NULL REFERENCES album(id),
  song_id  INTEGER NOT NULL REFERENCES song(id),
  track_no INTEGER NOT NULL CHECK (track_no > 0),
  PRIMARY KEY (album_id, track_no),
  UNIQUE (album_id, song_id)
);

CREATE SEQUENCE collaborator_id;
CREATE TABLE collaborator (
  id   INTEGER PRIMARY KEY DEFAULT nextval('collaborator_id'),
  name VARCHAR NOT NULL UNIQUE
);

CREATE TABLE song_collaborator (
  song_id         INTEGER NOT NULL REFERENCES song(id),
  collaborator_id INTEGER NOT NULL REFERENCES collaborator(id),
  PRIMARY KEY (song_id, collaborator_id)
);

CREATE TABLE song_link (
  song_id  INTEGER NOT NULL REFERENCES song(id),
  platform platform NOT NULL,
  url      VARCHAR NOT NULL,
  PRIMARY KEY (song_id, platform)
);

CREATE TABLE album_link (
  album_id INTEGER NOT NULL REFERENCES album(id),
  platform platform NOT NULL,
  url      VARCHAR NOT NULL,
  PRIMARY KEY (album_id, platform)
);

CREATE TABLE album_streaming (
  album_id INTEGER NOT NULL REFERENCES album(id),
  service  streaming_service NOT NULL,
  url      VARCHAR NOT NULL,
  PRIMARY KEY (album_id, service)
);

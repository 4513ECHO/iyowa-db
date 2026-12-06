CREATE TYPE album_type AS ENUM ('full', 'single', 'compilation');
CREATE TYPE platform AS ENUM ('youtube', 'niconico', 'twitter', 'booth', 'piapro');
CREATE TYPE streaming_service AS ENUM ('linkcore', 'spotify', 'apple_music');

CREATE SEQUENCE work_id;
CREATE TABLE work (
  id       INTEGER PRIMARY KEY DEFAULT nextval('work_id'),
  title    VARCHAR NOT NULL UNIQUE,
  title_en VARCHAR
);

CREATE SEQUENCE person_id;
CREATE TABLE person (
  id   INTEGER PRIMARY KEY DEFAULT nextval('person_id'),
  name VARCHAR NOT NULL UNIQUE
);

CREATE TABLE work_creator (
  work_id   INTEGER NOT NULL REFERENCES work(id),
  person_id INTEGER NOT NULL REFERENCES person(id),
  PRIMARY KEY (work_id, person_id)
);

CREATE SEQUENCE song_id;
CREATE TABLE song (
  id       INTEGER PRIMARY KEY DEFAULT nextval('song_id'),
  work_id  INTEGER NOT NULL REFERENCES work(id),
  title    VARCHAR NOT NULL, -- NOT UNIQUE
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
  title    VARCHAR NOT NULL, -- NOT UNIQUE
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

CREATE TABLE song_collaborator (
  song_id   INTEGER NOT NULL REFERENCES song(id),
  person_id INTEGER NOT NULL REFERENCES person(id),
  PRIMARY KEY (song_id, person_id)
);

CREATE TABLE song_link (
  song_id  INTEGER NOT NULL REFERENCES song(id),
  platform platform NOT NULL,
  url      VARCHAR NOT NULL,
  PRIMARY KEY (song_id, platform, url)
);

CREATE TABLE album_link (
  album_id INTEGER NOT NULL REFERENCES album(id),
  platform platform NOT NULL,
  url      VARCHAR NOT NULL,
  PRIMARY KEY (album_id, platform, url)
);

CREATE TABLE album_streaming (
  album_id INTEGER NOT NULL REFERENCES album(id),
  service  streaming_service NOT NULL,
  url      VARCHAR NOT NULL,
  PRIMARY KEY (album_id, service)
);

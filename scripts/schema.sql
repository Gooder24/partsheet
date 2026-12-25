-- Partsheet database. One file, FTS5 for search in titles and lyrics. Whoever changes songs changes songs_fts with it.
CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  group_id INTEGER,
  created TEXT NOT NULL,
  is_admin INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE user_settings (
  user_id INTEGER PRIMARY KEY REFERENCES users(id),
  bio TEXT NOT NULL DEFAULT '',
  instruments TEXT NOT NULL DEFAULT '',
  detailed_list INTEGER NOT NULL DEFAULT 1,
  mode TEXT CHECK (mode IN ('lyrics', 'chords', 'notes', 'manager')),
  nick_color TEXT
);
CREATE TABLE user_xp (
  user_id INTEGER PRIMARY KEY,
  add_song INTEGER NOT NULL DEFAULT 0,
  edit_song INTEGER NOT NULL DEFAULT 0,
  special INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE categories (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
CREATE TABLE instruments (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, is_primary INTEGER NOT NULL DEFAULT 0);
CREATE TABLE tag_groups (id INTEGER PRIMARY KEY, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL, color TEXT NOT NULL, position INTEGER NOT NULL);
CREATE TABLE tags (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, group_id INTEGER REFERENCES tag_groups(id));

CREATE TABLE songs (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  artist TEXT,                                   -- NULL: no artist (folk, carol, unknown)
  category_id INTEGER REFERENCES categories(id),
  capo INTEGER NOT NULL DEFAULT 0,
  capo_alt INTEGER,
  owner_id INTEGER,
  public INTEGER NOT NULL DEFAULT 1,
  nsfw INTEGER NOT NULL DEFAULT 0,
  needs_review INTEGER NOT NULL DEFAULT 0,       -- "bez kontroly": nobody has checked it yet
  difficulty TEXT CHECK (difficulty IN ('easy', 'normal', 'hard')),
  youtube TEXT,
  views INTEGER NOT NULL DEFAULT 0,
  created TEXT NOT NULL,
  modified TEXT NOT NULL,
  original_url TEXT,                             -- a parody: the page of its original, whose name and artist follow
  original_title TEXT,
  original_artist TEXT,
  dark INTEGER NOT NULL DEFAULT 0,               -- only for someone signed in
  chord_checks TEXT,                             -- JSON list of lines whose chords the import took from the original and is not sure of
  content TEXT NOT NULL                          -- chords over lyrics; the words alone are lyricsOf(content), worked out when read
);
CREATE TABLE song_tags (song_id INTEGER NOT NULL REFERENCES songs(id), tag_id INTEGER NOT NULL REFERENCES tags(id), PRIMARY KEY (song_id, tag_id));
CREATE TABLE song_instruments (song_id INTEGER NOT NULL REFERENCES songs(id), instrument_id INTEGER NOT NULL REFERENCES instruments(id), PRIMARY KEY (song_id, instrument_id));
-- only which song has which word: search asks nothing else, and the words themselves are in songs
CREATE VIRTUAL TABLE songs_fts USING fts5(title, artist, lyrics, content='', contentless_delete=1, detail=none, tokenize='unicode61 remove_diacritics 2');

CREATE TABLE songbooks (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  owner_id INTEGER,
  public INTEGER NOT NULL DEFAULT 0,
  group_id INTEGER,
  created TEXT,
  modified TEXT,
  categories TEXT NOT NULL DEFAULT '',          -- old format, normalised in E3 (songbook_songs)
  songs TEXT NOT NULL DEFAULT '',
  song_count INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE activity (
  id INTEGER PRIMARY KEY,
  username TEXT NOT NULL,
  type TEXT NOT NULL,
  time TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT ''
);
CREATE INDEX activity_time ON activity(time);
CREATE INDEX songs_views ON songs(views);

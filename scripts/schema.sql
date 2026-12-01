-- Partsheet database. One file, WAL, FTS5 for search in titles and lyrics.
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
  needs_review INTEGER NOT NULL DEFAULT 0,       -- "na kontrolu": not finished yet
  difficulty TEXT CHECK (difficulty IN ('easy', 'normal', 'hard')),
  youtube TEXT,
  views INTEGER NOT NULL DEFAULT 0,
  created TEXT NOT NULL,
  modified TEXT NOT NULL,
  content TEXT NOT NULL,                         -- source of truth: chords over lyrics
  lyrics TEXT NOT NULL,                          -- derived on save: words only, for Texty and search
  original_url TEXT,                             -- Dvorište: the parody's original on spevnik.mustangy.sk
  original_title TEXT,                           -- Dvorište: the original's name and artist, shown above the button
  original_artist TEXT,
  dark INTEGER NOT NULL DEFAULT 0,               -- Dvorište: seen only by someone signed in
  chord_checks TEXT                              -- Dvorište: JSON list of lines whose chords the import was unsure of; NULL once a person saves
);
CREATE TABLE song_tags (song_id INTEGER NOT NULL REFERENCES songs(id), tag_id INTEGER NOT NULL REFERENCES tags(id), PRIMARY KEY (song_id, tag_id));
CREATE TABLE song_instruments (song_id INTEGER NOT NULL REFERENCES songs(id), instrument_id INTEGER NOT NULL REFERENCES instruments(id), PRIMARY KEY (song_id, instrument_id));
CREATE VIRTUAL TABLE songs_fts USING fts5(title, artist, lyrics, content='songs', content_rowid='id', tokenize='unicode61 remove_diacritics 2');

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

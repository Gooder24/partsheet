//! data/zoznam.sqlite, next to the songbook's database: the catalogue of songs, what people changed in it and their XP. It is
//! a file of its own because partsheet-sync writes the songbook's database anew every week. `polozky` belongs to
//! scripts/sync-zoznam.mjs, which may rewrite it; `rucne`, `pocuvania` and `xp_events` belong to people.
use std::cell::OnceCell;
use std::collections::{HashMap, HashSet};
use std::time::Duration;

use rusqlite::{Connection, Params, Row, Transaction, TransactionBehavior};

use crate::db;
use crate::shared::zoznam::{kluc_interpretov, kluc_nazvu, yt_id};

// the text goes into the file as it is, so it is the same as in lib/server/zoznamDb.ts
const SCHEMA: &str = r#"
CREATE TABLE IF NOT EXISTS polozky (
  key TEXT PRIMARY KEY,                       -- sp:<spotify id>:<position>, yt:<video id>, par:<artist>|<title>
  poradie INTEGER NOT NULL,
  pozicia INTEGER,                            -- the position in the Spotify playlist, as people name it (#49)
  title TEXT NOT NULL,
  artist TEXT NOT NULL DEFAULT '',
  trvanie_ms INTEGER,
  spotify_id TEXT,
  in_spotify INTEGER NOT NULL DEFAULT 0,
  yt_id TEXT,
  zaklad TEXT NOT NULL DEFAULT 'none' CHECK (zaklad IN ('plan', 'edge', 'none')),
  poznamka TEXT,
  len_clen INTEGER NOT NULL DEFAULT 0,        -- seen only by someone signed in
  song_id INTEGER,                            -- found by sparuj(); a person's own choice is in rucne
  aktivna INTEGER NOT NULL DEFAULT 1          -- 0: no longer in the source
);
CREATE INDEX IF NOT EXISTS polozky_poradie ON polozky(poradie);
CREATE TABLE IF NOT EXISTS rucne (
  key TEXT PRIMARY KEY,
  stav TEXT CHECK (stav IN ('plan', 'work', 'edge', 'none')),  -- done and review come from the song itself
  clen TEXT,                                  -- username
  poznamka TEXT,                              -- NULL: the source's note, '': none
  yt_id TEXT,
  spotify_id TEXT,
  song_id INTEGER,                            -- 0: a person said the found song is another one
  sporny_od TEXT,                             -- who marked it „Sporný typ“
  kto TEXT, kedy TEXT
);
CREATE TABLE IF NOT EXISTS pocuvania (
  key TEXT NOT NULL, username TEXT NOT NULL,
  zdroj TEXT NOT NULL,                        -- the video (or Spotify track) that was listened to: a new link is unchecked again
  verdikt TEXT CHECK (verdikt IN ('sedi', 'ina', 'sporny')),   -- NULL: still listening
  zacate INTEGER NOT NULL, kedy TEXT,
  PRIMARY KEY (key, username)
);
CREATE TABLE IF NOT EXISTS xp_events (
  id INTEGER PRIMARY KEY, username TEXT NOT NULL, typ TEXT NOT NULL, ciel TEXT NOT NULL, body INTEGER NOT NULL, kedy TEXT NOT NULL,
  UNIQUE (username, typ, ciel)
);
CREATE INDEX IF NOT EXISTS xp_kedy ON xp_events(kedy);
"#;

thread_local!(static DB: OnceCell<Connection> = const { OnceCell::new() });

/// The catalogue's database, opened on first use. The songbook may have been written anew since the last start
/// (partsheet-sync), so its songs are tied again then.
fn with<T>(f: impl FnOnce(&Connection) -> T) -> T {
    DB.with(|c| f(c.get_or_init(|| {
        let db = Connection::open(db::beside("zoznam.sqlite")).unwrap_or_else(|e| panic!("zoznam.sqlite: {e}"));
        db.busy_timeout(Duration::from_secs(5)).unwrap_or_else(|e| panic!("zoznam.sqlite: {e}"));
        // the page reads while the sync writes; with WAL, NORMAL loses at most the last change when the power goes, never the file
        db.execute_batch("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL").and_then(|()| db.execute_batch(SCHEMA)).unwrap_or_else(|e| panic!("zoznam.sqlite: {e}"));
        db.set_prepared_statement_cache_capacity(64);
        naraz_v(&db, || sparuj(&db));
        db
    })))
}
pub fn all<T>(sql: &str, args: impl Params, row: impl FnMut(&Row) -> rusqlite::Result<T>) -> Vec<T> {
    with(|db| all_v(db, sql, args, row))
}
fn all_v<T>(db: &Connection, sql: &str, args: impl Params, row: impl FnMut(&Row) -> rusqlite::Result<T>) -> Vec<T> {
    db.prepare_cached(sql).and_then(|mut s| s.query_map(args, row)?.collect()).unwrap_or_else(|e| panic!("{e}: {sql}"))
}
/// The first row, None without one.
pub fn one<T>(sql: &str, args: impl Params, row: impl FnMut(&Row) -> rusqlite::Result<T>) -> Option<T> {
    all(sql, args, row).into_iter().next()
}
pub fn is(sql: &str, args: impl Params) -> bool {
    one(sql, args, |_| Ok(())).is_some()
}
/// How many rows it changed.
pub fn run(sql: &str, args: impl Params) -> usize {
    with(|db| db.prepare_cached(sql).and_then(|mut s| s.execute(args)).unwrap_or_else(|e| panic!("{e}: {sql}")))
}
/// Runs `f` in one transaction; a panic inside rolls it back.
pub fn naraz<T>(f: impl FnOnce() -> T) -> T {
    with(|db| naraz_v(db, f))
}
fn naraz_v<T>(db: &Connection, f: impl FnOnce() -> T) -> T {
    let t = Transaction::new_unchecked(db, TransactionBehavior::Immediate).unwrap_or_else(|e| panic!("zoznam.sqlite: {e}"));
    let out = f();
    t.commit().unwrap_or_else(|e| panic!("zoznam.sqlite: {e}"));
    out
}
/// Ties the rows to the songbook as it is now, inside `naraz`.
pub fn sparuj_znova() {
    with(sparuj);
}

/// a title of several words says which song it is also without the performer, „Aleluja“ or „Láska“ does not
fn vystizny(title: &str) -> bool {
    kluc_nazvu(title).len() >= 9 && crate::js::trim(title).contains(' ')
}
/// Someone with this many songs in the songbook and none in the catalogue has songs of their own, not covers of these.
const VLASTNE_PIESNE: usize = 8;

/// Ties catalogue rows to songs of the songbook: the same video, else the same title by the same artist, else the same
/// telling title when the songbook names nobody from the catalogue (it often names the author, not who plays it).
/// A tie holds while its song is there; a row whose song is gone is tied anew or untied.
fn sparuj(db: &Connection) {
    let mut podla_videa: HashMap<String, i64> = HashMap::new();
    let mut podla_nazvu: HashMap<String, Vec<(i64, Vec<String>)>> = HashMap::new();
    let mut piesni_od: HashMap<String, usize> = HashMap::new();
    let mut ids = HashSet::new();
    for (id, title, artist, youtube) in db::all("SELECT id, title, artist, youtube FROM songs ORDER BY public DESC, id", [], |r| {
        Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, Option<String>>(2)?, r.get::<_, Option<String>>(3)?))
    }) {
        ids.insert(id);
        if let Some(v) = yt_id(youtube.as_deref()) {
            podla_videa.entry(v).or_insert(id);
        }
        let kto = kluc_interpretov(artist.as_deref());
        for a in &kto {
            *piesni_od.entry(a.clone()).or_default() += 1;
        }
        podla_nazvu.entry(kluc_nazvu(&title)).or_default().push((id, kto));
    }
    podla_nazvu.remove("");
    let rows: Vec<(String, String, Vec<String>, Option<i64>, Option<String>)> = all_v(db, "SELECT p.key, p.title, p.artist, p.song_id AS stara, COALESCE(r.yt_id, p.yt_id) AS yt
        FROM polozky p LEFT JOIN rucne r ON r.key = p.key", [], |r| Ok((r.get(0)?, r.get(1)?, kluc_interpretov(Some(&r.get::<_, String>(2)?)), r.get(3)?, r.get(4)?)));
    let v_katalogu: HashSet<&String> = rows.iter().flat_map(|r| &r.2).collect();
    let neznamy = |kto: &[String]| kto.iter().all(|a| !v_katalogu.contains(a) && piesni_od[a] < VLASTNE_PIESNE);
    for (key, title, kto, stara, yt) in &rows {
        if stara.is_some_and(|s| ids.contains(&s)) {
            continue;
        }
        let menovci = podla_nazvu.get(&kluc_nazvu(title)).map_or(&[][..], |m| m);
        let nasla = yt.as_ref().and_then(|v| podla_videa.get(v).copied())
            .or_else(|| menovci.iter().find(|s| s.1.iter().any(|a| kto.contains(a))).map(|s| s.0))
            .or_else(|| menovci.iter().find(|s| neznamy(&s.1)).filter(|_| vystizny(title)).map(|s| s.0));
        if nasla != *stara {
            db.prepare_cached("UPDATE polozky SET song_id = ? WHERE key = ?").and_then(|mut s| s.execute((nasla, key))).unwrap_or_else(|e| panic!("zoznam.sqlite: {e}"));
        }
    }
}

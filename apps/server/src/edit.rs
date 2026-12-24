//! Port of lib/server/edit.ts.
use rusqlite::{Connection, params};
use serde::Serialize;
use serde_json::{Value, json};

use crate::auth::User;
use crate::ev::Form;
use crate::kontrola::TAG;
use crate::premietanie::song_changed;
use crate::shared::engine::{lyrics_of, normalize_content};
use crate::songs::Tag;
use crate::subor::{Subor, now};
use crate::zoznam::piesen_ulozena;
use crate::{db, js, re, stop};

// A song saved in Partsheet goes to two places: data/local-songs.json, which scripts/sync-live.mjs lays over
// the songs from spevnik.mustangy.sk at every sync (so the weekly sync keeps it), and the live database, so it
// shows at once. The old site does not learn about it.
const FIRST_NEW: i64 = 900_001;
const LOCAL: Subor = Subor { name: "local-songs.json", empty: "[]" };
const DIFFICULTIES: [&str; 3] = ["easy", "normal", "hard"];

pub struct SongEdit {
    pub title: String,
    pub artist: Option<String>,
    pub content: String,
    pub needs_review: bool,
    pub public: bool,
    pub difficulty: Option<String>,
    pub instruments: Vec<String>,
    pub tags: Vec<String>,
    pub youtube: Option<String>,
    pub nsfw: bool,
    pub capo: i64,
    /// None leaves the category as it is (a missing key in TypeScript)
    pub category: Option<Option<String>>,
}

/// What a song can carry: every instrument, tag and category the database knows, tags with their group's colour.
#[derive(Serialize)]
pub struct Choices {
    pub instruments: Vec<String>,
    pub tags: Vec<Tag>,
    pub categories: Vec<String>,
}
pub fn choices() -> Choices {
    Choices {
        instruments: db::all("SELECT name FROM instruments ORDER BY is_primary DESC, id", [], |r| r.get(0)),
        tags: db::all("SELECT t.name, g.color FROM tags t LEFT JOIN tag_groups g ON g.id = t.group_id ORDER BY t.name", [], |r| {
            Ok(Tag { name: r.get(0)?, color: r.get(1)? })
        }),
        categories: db::all("SELECT name FROM categories ORDER BY id", [], |r| r.get(0)),
    }
}

// Accepts YouTube links (watch, shorts, live, clip, youtu.be) and any other http(s) reference link that songs from
// spevnik.mustangy.sk carry (mladeznickyspevnik.sk, kapucini.sk, …), rejecting javascript:/ftp:/broken text.
fn clean_link(raw: &str) -> Option<String> {
    if js::len16(raw) > 300 || raw.chars().any(js::is_space) {
        return None;
    }
    let with_scheme = if re!(r"^[a-z][a-z0-9+.-]*:", "i").test(raw) { raw.to_string() } else { format!("https://{raw}") };
    let u = url::Url::parse(&with_scheme).ok()?;
    if !matches!(u.scheme(), "http" | "https") || !u.host_str()?.contains('.') {
        return None;
    }
    Some(with_scheme)
}

/// The fields of the editor's form, checked; a sentence saying what is wrong otherwise.
pub fn clean_edit(form: &Form) -> Result<SongEdit, String> {
    let title = js::trim(form.text("title")).to_string();
    let artist = Some(js::trim(form.text("artist")).to_string()).filter(|a| !a.is_empty());
    // trailing spaces on a line and blank lines at the end carry nothing; spaces inside keep the chords in place
    let content = normalize_content(form.text("content")).split('\n').map(js::trim_end).collect::<Vec<_>>().join("\n");
    let content = content.trim_matches('\n').to_string();
    if title.is_empty() {
        return Err("Pieseň potrebuje názov.".into());
    }
    if content.is_empty() {
        return Err("Pieseň potrebuje text.".into());
    }
    if js::len16(&title) > 200 || artist.as_ref().is_some_and(|a| js::len16(a) > 200) || js::len16(&content) > 20_000 {
        return Err("Toto je na pieseň priveľa textu.".into());
    }
    let difficulty = form.text("difficulty");
    let youtube_raw = js::trim(form.text("youtube"));
    let youtube = if youtube_raw.is_empty() { None } else { clean_link(youtube_raw) };
    if !youtube_raw.is_empty() && youtube.is_none() {
        return Err("Odkaz nevyzerá ako platná webová adresa.".into());
    }
    let capo = match js::whole(js::number(form.text("capo"))) {
        Some(c) if (0..=11).contains(&c) => c,
        _ => return Err("Capo je od 0 do 11.".into()),
    };
    // only what the database knows: a stray name from an old form is left out, not made up
    let known = choices();
    let tag_names: Vec<String> = known.tags.iter().map(|t| t.name.clone()).collect();
    let cat = js::trim(form.text("category"));
    let category = known.categories.iter().find(|c| !cat.is_empty() && c.to_lowercase() == cat.to_lowercase()).cloned().map(Some);
    Ok(SongEdit {
        title,
        artist,
        content,
        // Viditeľnosť as the old site has it: public, review (seen, not finished) or private
        needs_review: form.get("visibility") == Some("review"),
        public: form.get("visibility") != Some("private"),
        difficulty: DIFFICULTIES.contains(&difficulty).then(|| difficulty.to_string()),
        instruments: pick(form, "instruments", &known.instruments),
        tags: pick(form, "tags", &tag_names),
        youtube,
        nsfw: form.get("nsfw") == Some("on"),
        capo,
        category,
    })
}
/// The values of a field that the database knows, each once, in the order they came.
fn pick(form: &Form, name: &str, from: &[String]) -> Vec<String> {
    let mut out: Vec<String> = vec![];
    for t in form.texts(name) {
        if from.iter().any(|x| x == t) && !out.iter().any(|x| x == t) {
            out.push(t.to_string());
        }
    }
    out
}

fn run(db: &Connection, sql: &str, args: impl rusqlite::Params) -> usize {
    db.execute(sql, args).unwrap_or_else(|e| db::failed(e, sql))
}
fn one<T>(db: &Connection, sql: &str, args: impl rusqlite::Params, row: impl FnOnce(&rusqlite::Row) -> rusqlite::Result<T>) -> Option<T> {
    db.query_row(sql, args, row).map(Some).or_else(|e| match e {
        rusqlite::Error::QueryReturnedNoRows => Ok(None),
        e => Err(e),
    }).unwrap_or_else(|e| db::failed(e, sql))
}
fn many<T>(db: &Connection, sql: &str, row: impl FnMut(&rusqlite::Row) -> rusqlite::Result<T>) -> Vec<T> {
    let mut s = db.prepare(sql).unwrap_or_else(|e| db::failed(e, sql));
    s.query_map([], row).and_then(Iterator::collect).unwrap_or_else(|e| db::failed(e, sql))
}

fn category_id(db: &Connection, name: Option<&str>) -> Option<i64> {
    let name = name.filter(|n| !n.is_empty())?;
    one(db, "SELECT id FROM categories WHERE lower(name) = lower(?)", [js::trim(name)], |r| r.get::<_, i64>(0))
}

fn read_local() -> Vec<Value> {
    match LOCAL.read() {
        Value::Array(a) => a,
        _ => panic!("local-songs.json: not a list"),
    }
}
fn write_local(entries: Vec<Value>) {
    LOCAL.write(&Value::Array(entries));
}
/// Object.assign: the keys go in order; one that is there keeps its place.
fn assign(entry: &mut Value, pairs: Vec<(&str, Value)>) {
    let o = entry.as_object_mut().expect("local-songs.json: entry");
    for (k, v) in pairs {
        o.insert(k.to_string(), v);
    }
}
fn names_of(db: &Connection, id: i64) -> Vec<String> {
    many(db, &format!("SELECT t.name FROM song_tags st JOIN tags t ON t.id = st.tag_id WHERE st.song_id = {id}"), |r| r.get(0))
}
fn position(entries: &[Value], id: i64) -> Option<usize> {
    entries.iter().position(|e| e["id"].as_i64() == Some(id))
}

/// Saves a song; without an id it is a new one. Returns its id.
pub fn save_song(user: &User, edit: &SongEdit, id: Option<i64>) -> i64 {
    let at = now();
    let lyrics = lyrics_of(&edit.content);
    let mut entries = read_local();
    let nova = id.is_none();
    let (id, overena) = db::write(|db| {
        let (id, overena, category) = match id {
            Some(id) => {
                let old = one(db, "SELECT title, artist, lyrics, category_id, needs_review FROM songs WHERE id = ?", [id], |r| {
                    Ok((r.get::<_, String>(0)?, r.get::<_, Option<String>>(1)?, r.get::<_, String>(2)?, r.get::<_, Option<i64>>(3)?, r.get::<_, i64>(4)?))
                })
                .unwrap_or_else(|| stop!(format!("no song {id}")));
                // a private song saved in the editor is not „na kontrolu“ either, but nobody has checked it
                let overena = old.4 != 0 && !edit.needs_review && edit.public;
                let category = match &edit.category {
                    Some(name) => category_id(db, name.as_deref()).or(old.3),
                    None => old.3,
                };
                run(db, "INSERT INTO songs_fts(songs_fts, rowid, title, artist, lyrics) VALUES('delete', ?, ?, ?, ?)", params![id, old.0, old.1, old.2]);
                run(
                    db,
                    "UPDATE songs SET title = ?, artist = ?, category_id = ?, content = ?, lyrics = ?, needs_review = ?, public = ?, difficulty = ?, youtube = ?, nsfw = ?,
                     capo = ?, modified = ? WHERE id = ?",
                    params![edit.title, edit.artist, category, edit.content, lyrics, edit.needs_review as i64, edit.public as i64, edit.difficulty, edit.youtube, edit.nsfw as i64, edit.capo, at, id],
                );
                (id, overena, category)
            }
            None => {
                // Math.max over the ids of the file and of the database
                let in_file = entries.iter().map(|e| js::number_of(&e["id"])).fold((FIRST_NEW - 1) as f64, f64::max);
                let in_db = one(db, "SELECT max(id) FROM songs", [], |r| r.get::<_, Option<i64>>(0)).flatten().unwrap_or(0);
                let id = FIRST_NEW.max(in_file.max(in_db as f64) as i64 + 1);
                let category = category_id(db, edit.category.clone().flatten().as_deref())
                    .or_else(|| category_id(db, Some(&std::env::var("SPEVNIK_CATEGORY").unwrap_or_else(|_| "Duchovné".into()))));
                run(
                    db,
                    "INSERT INTO songs (id, title, artist, category_id, owner_id, public, needs_review, difficulty, youtube, nsfw, capo, created, modified, content, lyrics)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                    params![id, edit.title, edit.artist, category, user.id, edit.public as i64, edit.needs_review as i64, edit.difficulty, edit.youtube, edit.nsfw as i64, edit.capo, at, at, edit.content, lyrics],
                );
                (id, false, category)
            }
        };
        run(db, "DELETE FROM song_tags WHERE song_id = ?", [id]);
        run(db, "DELETE FROM song_instruments WHERE song_id = ?", [id]);
        for t in &edit.tags {
            run(db, "INSERT INTO song_tags (song_id, tag_id) SELECT ?, id FROM tags WHERE name = ?", params![id, t]);
        }
        for i in &edit.instruments {
            run(db, "INSERT INTO song_instruments (song_id, instrument_id) SELECT ?, id FROM instruments WHERE name = ?", params![id, i]);
        }
        run(db, "INSERT INTO songs_fts(rowid, title, artist, lyrics) VALUES (?, ?, ?, ?)", params![id, edit.title, edit.artist, lyrics]);

        let at_entry = match position(&entries, id) {
            Some(i) => i,
            None => {
                entries.push(json!({ "id": id }));
                if id >= FIRST_NEW {
                    assign(entries.last_mut().unwrap(), vec![("owner", json!(user.username)), ("create_date", json!(at))]);
                }
                entries.len() - 1
            }
        };
        let mut pairs = vec![
            ("title", json!(edit.title)),
            ("artist", json!(edit.artist)),
            ("content", json!(edit.content)),
            ("fixed", json!(!edit.needs_review)),
            ("modified_date", json!(at)),
            ("tags", json!(edit.tags.join(","))),
            ("difficulty", json!(edit.difficulty)),
            ("instruments", json!(edit.instruments.join(","))),
            ("youtube_link", json!(edit.youtube)),
            ("is_nsfw", json!(edit.nsfw as i64)),
            ("is_public", json!(edit.public as i64)),
            ("capo", json!(edit.capo)),
        ];
        if let Some(c) = category {
            pairs.push(("category", json!(c)));
        }
        pairs.push(("source", json!(format!("upravené v Partsheete: {}, {at}", user.username))));
        assign(&mut entries[at_entry], pairs);
        write_local(entries);
        (id, overena)
    });
    song_changed(id);
    piesen_ulozena(user, id, nova, overena);
    id
}

/// Marks a song checked with its recording, or back „na kontrolu“, without the editor (/zoznam): its words stay as they are.
pub fn set_checked(user: &User, id: i64, checked: bool) {
    let at = now();
    let mut entries = read_local();
    let changed = db::write(|db| {
        let old = one(db, "SELECT needs_review FROM songs WHERE id = ?", [id], |r| r.get::<_, i64>(0)).unwrap_or_else(|| stop!(format!("no song {id}")));
        if (old == 0) == checked {
            return false;
        }
        run(db, "UPDATE songs SET needs_review = ?, modified = ? WHERE id = ?", params![if checked { 0 } else { 1 }, at, id]);
        let at_entry = match position(&entries, id) {
            Some(i) => i,
            None => {
                entries.push(json!({ "id": id }));
                entries.len() - 1
            }
        };
        if checked && run(db, "DELETE FROM song_tags WHERE song_id = ? AND tag_id IN (SELECT id FROM tags WHERE name = ?)", params![id, TAG]) > 0 {
            let names = names_of(db, id);
            assign(&mut entries[at_entry], vec![("tags", json!(names.join(",")))]);
        }
        assign(
            &mut entries[at_entry],
            vec![("fixed", json!(checked)), ("modified_date", json!(at)), ("source", json!(format!("upravené v Partsheete: {}, {at}", user.username)))],
        );
        write_local(entries);
        true
    });
    if !changed {
        return;
    }
    song_changed(id);
    piesen_ulozena(user, id, false, checked);
}

/// Whether a song was made in Partsheet, not taken from spevnik.mustangy.sk (whose songs the sync brings back).
pub fn own_song(id: i64) -> bool {
    id >= FIRST_NEW
}

/// Deletes a song made in Partsheet. Its entry in local-songs.json becomes { id, deleted: true }: the sync leaves it
/// out and a new song does not get its id, which notes and songbooks may still name.
pub fn delete_song(user: &User, id: i64) {
    if !own_song(id) {
        stop!(format!("song {id} is from spevnik.mustangy.sk"));
    }
    let mut entries = read_local();
    db::write(|db| {
        if let Some((title, artist, lyrics)) = one(db, "SELECT title, artist, lyrics FROM songs WHERE id = ?", [id], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, Option<String>>(1)?, r.get::<_, String>(2)?))
        }) {
            run(db, "INSERT INTO songs_fts(songs_fts, rowid, title, artist, lyrics) VALUES('delete', ?, ?, ?, ?)", params![id, title, artist, lyrics]);
        }
        run(db, "DELETE FROM song_tags WHERE song_id = ?", [id]);
        run(db, "DELETE FROM song_instruments WHERE song_id = ?", [id]);
        run(db, "DELETE FROM songs WHERE id = ?", [id]);
        let gone = json!({ "id": id, "deleted": true, "modified_date": now(), "source": format!("vymazané v Partsheete: {}, {}", user.username, now()) });
        match position(&entries, id) {
            Some(i) => entries[i] = gone,
            None => entries.push(gone),
        }
        write_local(entries);
    });
    song_changed(id);
}

/// Who added the song, None for one nobody added.
pub fn owner_of(id: i64) -> Option<i64> {
    db::one("SELECT owner_id FROM songs WHERE id = ?", [id], |r| r.get::<_, Option<i64>>(0)).flatten()
}

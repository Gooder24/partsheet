//! Port of lib/server/songbookEdit.ts: a songbook made or changed in Partsheet goes to the live database, so it shows at
//! once, and to local-songbooks.json, which the sync lays over the old site's songbooks (an entry with the id of one of
//! them replaces it). A removed songbook stays there with is_public 0, so the sync leaves it out and it can come back.
use std::collections::{BTreeMap, HashSet};

use rusqlite::params;
use serde_json::{Value, json};

use crate::auth::User;
use crate::ev::Form;
use crate::subor::{Subor, now};
use crate::{db, js, re};

const LOCAL: Subor = Subor { name: "local-songbooks.json", empty: "[]" };
const FIRST_NEW: i64 = 1001;
const MAX_SONGS: usize = 500;
const ZLE: &str = "Piesne spevníka neprišli celé, skús uložiť znova.";

#[derive(Clone)]
pub struct Chapter {
    pub name: String,
    pub songs: Vec<i64>,
    /// the chapters of the saved songbook it is made of
    pub from: Option<Vec<i64>>,
}
#[derive(Clone)]
pub struct SongbookEdit {
    pub name: String,
    pub description: String,
    pub chapters: Vec<Chapter>,
}
/// A songbook as the editor starts from it: `edit` is what the page gets, `hidden` the songs Partsheet does not have.
pub struct ForEdit {
    pub id: i64,
    pub owner_id: Option<i64>,
    pub hidden: usize,
    pub edit: Value,
}

/// `String(v ?? '')` of a field of a value from JSON
fn texu(v: Option<&Value>) -> String {
    match v {
        None | Some(Value::Null) => String::new(),
        Some(v) => js::text_of(v),
    }
}
/// `arr.map(Number).filter(n => Number.isInteger(n) && n >= min)` of a field that is an array, else nothing
fn whole_list(v: Option<&Value>, min: i64) -> Vec<i64> {
    v.and_then(Value::as_array).map_or_else(Vec::new, |a| {
        a.iter().filter_map(|x| js::whole(js::number_of(x))).filter(|n| *n >= min).collect()
    })
}
fn digits(s: &str) -> Option<i64> {
    (!s.is_empty() && s.bytes().all(|b| b.is_ascii_digit())).then(|| s.parse().ok()).flatten()
}

/// The editor's form, cleaned; or the sentence to show when it is not saved.
pub fn clean_songbook(form: &Form) -> Result<SongbookEdit, String> {
    let name = js::trim(form.text("name")).to_string();
    let description = js::one_line(form.text("description"));
    if name.is_empty() {
        return Err("Spevník potrebuje názov.".into());
    }
    if js::len16(&name) > 120 || js::len16(&description) > 500 {
        return Err("Toto je na spevník priveľa textu.".into());
    }
    let raw = match js::parse(if form.has("chapters") { form.text("chapters") } else { "[]" }) {
        Some(Value::Array(a)) => a,
        _ => return Err(ZLE.into()),
    };
    let mut chapters: Vec<Chapter> = raw
        .iter()
        .map(|c| Chapter {
            // a comma would split the chapter in the old site's format
            name: js::slice16(&js::one_line(&texu(c.get("name")).replace(',', " ")), 0, 120).to_string(),
            songs: whole_list(c.get("songs"), 1),
            from: Some(whole_list(c.get("from"), 0)),
        })
        .collect();
    if chapters.is_empty() {
        chapters.push(Chapter { name: String::new(), songs: vec![], from: None });
    }
    if chapters.iter().map(|c| c.songs.len()).sum::<usize>() > MAX_SONGS {
        return Err(format!("Spevník má najviac {MAX_SONGS} piesní."));
    }
    // only songs the database has: an id from an old page is left out, not kept as a hole
    let all: Vec<i64> = chapters.iter().flat_map(|c| c.songs.iter().copied()).collect();
    let known = in_library(&all);
    for c in &mut chapters {
        c.songs.retain(|s| known.contains(s));
    }
    Ok(SongbookEdit { name, description, chapters })
}

/// The ids among these that are songs in Partsheet.
fn in_library(ids: &[i64]) -> HashSet<i64> {
    let mut u = ids.to_vec();
    u.sort_unstable();
    u.dedup();
    if u.is_empty() {
        return HashSet::new();
    }
    db::all(&format!("SELECT id FROM songs WHERE id IN ({})", db::list(&u)), [], |r| r.get(0)).into_iter().collect()
}

/// The old site's two columns back to chapters, empty ones kept; a song in a chapter the names do not list gets one.
fn decode(categories: &str, songs: &str) -> Vec<Chapter> {
    let mut m: BTreeMap<i64, Chapter> = BTreeMap::new();
    for c in categories.split(',') {
        // `.` ends at a line break: such a name is not one
        if let Some(f) = re!(r"^(\d+)-(.*)$").find(js::trim(c)) {
            if let Some(n) = digits(f.get(1)) {
                m.insert(n, Chapter { name: js::trim(f.get(2)).to_string(), songs: vec![], from: None });
            }
        }
    }
    for p in songs.split(|c: char| c == ',' || c == ';' || js::is_space(c)) {
        if let Some((ch, s)) = p.split_once('-') {
            if let (Some(ch), Some(s)) = (digits(ch), digits(s)) {
                m.entry(ch).or_insert_with(|| Chapter { name: String::new(), songs: vec![], from: None }).songs.push(s);
            }
        }
    }
    if m.is_empty() {
        return vec![Chapter { name: String::new(), songs: vec![], from: None }];
    }
    m.into_values().collect()
}

/// Chapters to the old site's two columns: "1-Name,2-Other" and "1-52,1-60,2-7,".
fn encode(chapters: &[Chapter]) -> (String, String) {
    let categories = chapters.iter().enumerate().map(|(i, c)| format!("{}-{}", i + 1, c.name)).collect::<Vec<_>>().join(",");
    let songs: String = chapters.iter().enumerate().flat_map(|(i, c)| c.songs.iter().map(move |s| format!("{}-{s},", i + 1))).collect();
    (categories, songs)
}

/// The songbook as the editor starts from it; None when there is none on the site.
pub fn songbook_for_edit(id: i64) -> Option<ForEdit> {
    let (name, description, owner_id, categories, songs) = db::one(
        "SELECT name, description, owner_id, categories, songs FROM songbooks WHERE id = ? AND public = 1",
        [id],
        |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, Option<i64>>(2)?, r.get::<_, String>(3)?, r.get::<_, String>(4)?)),
    )?;
    // a songbook of the old site can hold songs of its other categories, which Partsheet does not have: the editor
    // shows only the ones it has, and saving keeps the others (save_songbook)
    let whole = decode(&categories, &songs);
    let all: Vec<i64> = whole.iter().flat_map(|c| c.songs.iter().copied()).collect();
    let known = in_library(&all);
    let hidden = all.iter().filter(|s| !known.contains(s)).collect::<HashSet<_>>().len();
    let chapters: Vec<Value> = whole
        .iter()
        .enumerate()
        .map(|(i, c)| {
            json!({
                "name": c.name,
                "songs": c.songs.iter().filter(|s| known.contains(s)).collect::<Vec<_>>(),
                "from": [i],
                "hidden": c.songs.iter().filter(|s| !known.contains(s)).count(),
            })
        })
        .collect();
    Some(ForEdit {
        id,
        owner_id,
        hidden,
        edit: json!({ "name": name, "description": js::one_line(&description), "chapters": chapters }),
    })
}

/// Sets these fields of an entry in the order given, as Object.assign does.
fn assign(entry: &mut Value, pairs: Vec<(&str, Value)>) {
    let m = entry.as_object_mut().expect("entry");
    for (k, v) in pairs {
        m.insert(k.into(), v);
    }
}
fn position(list: &[Value], id: i64) -> Option<usize> {
    list.iter().position(|e| e.get("id").and_then(Value::as_i64) == Some(id))
}

/// Saves a new songbook (no id, owned by the user) or an edited one, and returns its id.
pub fn save_songbook(user: &User, edit: &SongbookEdit, id: Option<i64>) -> i64 {
    let at = now();
    let mut chapters = edit.chapters.clone();
    if let Some(id) = id {
        // the songs Partsheet does not have go with their chapter: to the edited chapter that holds it (from), or, when
        // the editor did not say, to the one with the same place, or the last
        let old = db::one("SELECT categories, songs FROM songbooks WHERE id = ?", [id], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)));
        if let Some((categories, songs)) = old {
            let before = decode(&categories, &songs);
            let all: Vec<i64> = before.iter().flat_map(|c| c.songs.iter().copied()).collect();
            let known = in_library(&all);
            for (i, c) in before.iter().enumerate() {
                let to = chapters.iter().position(|x| x.from.as_ref().is_some_and(|f| f.contains(&(i as i64)))).unwrap_or(i.min(chapters.len() - 1));
                chapters[to].songs.extend(c.songs.iter().filter(|s| !known.contains(s)));
            }
        }
    }
    let (categories, songs) = encode(&chapters);
    let count = chapters.iter().flat_map(|c| c.songs.iter()).collect::<HashSet<_>>().len() as i64;
    let mut list = LOCAL.read();
    let list = list.as_array_mut().expect("local-songbooks.json");

    db::write(|conn| {
        let id = match id {
            Some(id) => {
                let (owner, group, created): (Option<i64>, Option<i64>, Option<String>) = conn
                    .query_row("SELECT owner_id, group_id, created FROM songbooks WHERE id = ?", [id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
                    .unwrap_or_else(|_| panic!("no songbook {id}"));
                conn.execute(
                    "UPDATE songbooks SET name = ?, description = ?, categories = ?, songs = ?, song_count = ?, modified = ? WHERE id = ?",
                    params![edit.name, edit.description, categories, songs, count, at, id],
                )
                .expect("songbook update");
                let pos = position(list, id);
                let mut entry = match pos {
                    Some(p) => std::mem::take(&mut list[p]),
                    None => json!({ "id": id, "owner": owner, "is_public": 1, "group_id": group, "create_date": created.unwrap_or_else(|| at.clone()) }),
                };
                assign_saved(&mut entry, edit, &categories, &songs, &at);
                match pos {
                    Some(p) => list[p] = entry,
                    None => list.push(entry),
                }
                id
            }
            None => {
                let db_max: Option<i64> = conn.query_row("SELECT max(id) FROM songbooks", [], |r| r.get(0)).expect("max id");
                let taken = list.iter().filter_map(|e| e.get("id").and_then(Value::as_i64)).fold(FIRST_NEW - 1, i64::max).max(db_max.unwrap_or(0));
                let id = taken + 1;
                conn.execute(
                    "INSERT INTO songbooks (id, name, description, owner_id, public, group_id, created, modified, categories, songs, song_count) VALUES (?, ?, ?, ?, 1, NULL, ?, ?, ?, ?, ?)",
                    params![id, edit.name, edit.description, user.id, at, at, categories, songs, count],
                )
                .expect("songbook insert");
                let mut entry = json!({
                    "id": id, "owner": user.id, "is_public": 1, "group_id": null, "create_date": at,
                    "source": format!("založené v Partsheete: {}, {at}", user.username),
                });
                assign_saved(&mut entry, edit, &categories, &songs, &at);
                list.push(entry);
                id
            }
        };
        LOCAL.write(&Value::Array(list.clone()));
        id
    })
}

/// What a saved songbook sets in its entry of local-songbooks.json, and drops the mark of a removal.
fn assign_saved(entry: &mut Value, edit: &SongbookEdit, categories: &str, songs: &str, at: &str) {
    assign(
        entry,
        vec![
            ("name", json!(edit.name)),
            ("description", json!(edit.description)),
            ("is_public", json!(1)),
            ("modified_date", json!(at)),
            ("categories", json!(categories)),
            ("songs", json!(songs)),
        ],
    );
    entry.as_object_mut().expect("entry").shift_remove("removed");
}

/// Takes a songbook off the site; its row stays in local-songbooks.json with is_public 0.
pub fn remove_songbook(user: &User, id: i64) {
    let at = now();
    let mut list = LOCAL.read();
    let list = list.as_array_mut().expect("local-songbooks.json");
    db::write(|conn| {
        let (name, description, owner, group, created, modified, categories, songs): (
            String, String, Option<i64>, Option<i64>, Option<String>, Option<String>, String, String,
        ) = conn
            .query_row(
                "SELECT name, description, owner_id, group_id, created, modified, categories, songs FROM songbooks WHERE id = ?",
                [id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?, r.get(7)?)),
            )
            .unwrap_or_else(|_| panic!("no songbook {id}"));
        conn.execute("DELETE FROM songbooks WHERE id = ?", [id]).expect("songbook delete");
        let pos = position(list, id);
        let mut entry = match pos {
            Some(p) => std::mem::take(&mut list[p]),
            None => json!({
                "id": id, "name": name, "description": description, "owner": owner, "is_public": 0, "group_id": group,
                "create_date": created.unwrap_or_else(|| at.clone()), "modified_date": modified.unwrap_or_else(|| at.clone()),
                "categories": categories, "songs": songs,
            }),
        };
        assign(&mut entry, vec![("is_public", json!(0)), ("removed", json!(format!("odstránené v Partsheete: {}, {at}", user.username)))]);
        match pos {
            Some(p) => list[p] = entry,
            None => list.push(entry),
        }
        LOCAL.write(&Value::Array(list.clone()));
    });
}

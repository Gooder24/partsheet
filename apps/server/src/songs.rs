//! The library: lists of songs, whole songs and what the side panel counts.
use std::collections::{BTreeMap, HashMap};

use rusqlite::{Row, params_from_iter};
use serde::Serialize;
use serde_json::{Value, json};

use crate::auth::User;
use crate::ev::Ev;
use crate::shared::search::{Filter, Segment, filter_of, matched_line, terms_of};
use crate::shared::tempo;
use crate::program_store::programy;
use crate::song_notes::tempos;
use crate::{db, js, re};

/// Who is looking: a private song is seen only by the one who added it and by an admin.
pub type Viewer<'a> = Option<&'a User>;
/// The condition for `songs s`; the id is a number, so it can stand in the SQL itself.
pub fn seen_by(v: Viewer) -> String {
    match v {
        Some(u) if u.admin => "1 = 1".into(),
        Some(u) => format!("(s.public = 1 OR s.owner_id = {})", u.id),
        None => "s.public = 1".into(),
    }
}

#[derive(Serialize, Clone)]
pub struct Tag {
    pub name: String,
    pub color: Option<String>,
}
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct SongListItem {
    pub id: i64,
    pub title: String,
    pub artist: Option<String>,
    pub category: Option<String>,
    pub public: bool,
    pub nsfw: bool,
    pub needs_review: bool,
    /// easy, normal, hard
    pub difficulty: Option<String>,
    pub views: i64,
    pub tags: Vec<Tag>,
    pub instruments: Vec<String>,
    /// beats a minute from the song's notes (Q:), null without notes or tempo
    pub tempo: Option<i64>,
    pub line: Option<Vec<Segment>>,
}
#[derive(Serialize, Clone)]
pub struct ListedSong {
    pub id: i64,
    pub title: String,
    pub artist: Option<String>,
}

const COLUMNS: &str = "s.id, s.title, s.artist, c.name AS category, s.public, s.nsfw, s.needs_review, s.difficulty, s.views, s.lyrics";
const FROM: &str = "FROM songs s LEFT JOIN categories c ON c.id = s.category_id";
// id breaks ties so the list, Predošlá and Ďalšia always agree on the order
const ORDER: &str = "ORDER BY s.views DESC, s.id";

/// An item with its lyrics, tags and the rest still to come.
fn item(r: &Row) -> rusqlite::Result<(SongListItem, String)> {
    let yes = |i| r.get::<_, i64>(i).map(|n| n != 0);
    Ok((SongListItem {
        id: r.get(0)?,
        title: r.get(1)?,
        artist: r.get(2)?,
        category: r.get(3)?,
        public: yes(4)?,
        nsfw: yes(5)?,
        needs_review: yes(6)?,
        difficulty: r.get(7)?,
        views: r.get(8)?,
        tags: vec![],
        instruments: vec![],
        tempo: None,
        line: None,
    }, r.get(9)?))
}
/// `items(where…)`: the tail of the SQL after FROM, and its parameters.
fn items(tail: &str, params: &[String], terms: &[String]) -> Vec<(SongListItem, String)> {
    let mut rows = db::all(&format!("SELECT {COLUMNS} {FROM} {tail}"), params_from_iter(params), item);
    decorate(&mut rows, |r| &mut r.0);
    if !terms.is_empty() {
        for (s, lyrics) in &mut rows {
            s.line = matched_line(lyrics, terms);
        }
    }
    rows
}
fn decorate<T>(rows: &mut [T], of: impl Fn(&mut T) -> &mut SongListItem) {
    if rows.is_empty() {
        return;
    }
    let at: HashMap<i64, usize> = rows.iter_mut().enumerate().map(|(i, r)| (of(r).id, i)).collect();
    let ids = db::list(&rows.iter_mut().map(|r| of(r).id).collect::<Vec<_>>());
    for (id, tag) in db::all(&format!("SELECT st.song_id, t.name, g.color FROM song_tags st JOIN tags t ON t.id = st.tag_id LEFT JOIN tag_groups g ON g.id = t.group_id
        WHERE st.song_id IN ({ids}) ORDER BY g.position IS NULL, g.position, t.name"), [], |r| Ok((r.get::<_, i64>(0)?, Tag { name: r.get(1)?, color: r.get(2)? }))) {
        of(&mut rows[at[&id]]).tags.push(tag);
    }
    for (id, name) in db::all(&format!("SELECT si.song_id, i.name FROM song_instruments si JOIN instruments i ON i.id = si.instrument_id WHERE si.song_id IN ({ids}) ORDER BY i.id"), [], |r| Ok((r.get::<_, i64>(0)?, r.get(1)?))) {
        of(&mut rows[at[&id]]).instruments.push(name);
    }
    let bpm = tempos();
    for r in rows {
        let s = of(r);
        s.tempo = bpm.get(&s.id).copied();
    }
}

/// Songs by id as list items, in no particular order; ids without a song are left out.
pub fn decorate_ids(ids: &[i64], viewer: Viewer) -> Vec<SongListItem> {
    if ids.is_empty() {
        return vec![];
    }
    items(&format!("WHERE s.id IN ({}) AND {}", db::list(ids), seen_by(viewer)), &[], &[]).into_iter().map(|r| r.0).collect()
}

/// The FROM tail and its parameters for a search and filter, used by both the list and its order.
fn narrowed(terms: &[String], f: &Filter, viewer: Viewer) -> (String, Vec<String>) {
    let (mut on, mut params) = (vec![seen_by(viewer)], vec![]);
    let mut add = |sql: &str, p: String| {
        if !p.is_empty() {
            on.push(sql.into());
            params.push(p);
        }
    };
    add("songs_fts MATCH ?", terms.iter().map(|t| format!("\"{t}\"*")).collect::<Vec<_>>().join(" "));
    add("s.category_id IN (SELECT id FROM categories WHERE name = ?)", f.category.clone());
    add("s.id IN (SELECT st.song_id FROM song_tags st JOIN tags t ON t.id = st.tag_id WHERE t.name = ?)", f.tag.clone());
    add("s.difficulty = ?", f.difficulty.clone());
    add("s.id IN (SELECT si.song_id FROM song_instruments si JOIN instruments i ON i.id = si.instrument_id WHERE i.name = ?)", f.instrument.clone());
    if !f.tempo.is_empty() {
        let ids: Vec<i64> = tempos().iter().filter(|(_, bpm)| tempo::band(**bpm).id == f.tempo).map(|(id, _)| *id).collect();
        on.push(format!("s.id IN ({})", if ids.is_empty() { "NULL".into() } else { db::list(&ids) }));
    }
    (format!("{} WHERE {} {ORDER}", if terms.is_empty() { "" } else { "JOIN songs_fts f ON f.rowid = s.id" }, on.join(" AND ")), params)
}

/// The whole list in its order, title only: what Predošlá, Ďalšia and swipe walk through.
pub fn library_order(viewer: Viewer, q: &str, f: &Filter) -> Vec<ListedSong> {
    let (sql, params) = narrowed(&terms_of(q), f, viewer);
    db::all(&format!("SELECT s.id, s.title, s.artist FROM songs s {sql}"), params_from_iter(params), |r| Ok(ListedSong { id: r.get(0)?, title: r.get(1)?, artist: r.get(2)? }))
}

fn named(sql: &str) -> Vec<Value> {
    db::all(sql, [], |r| Ok(json!({ "name": r.get::<_, String>(0)?, "n": r.get::<_, i64>(1)? })))
}
/// Every tag, difficulty and instrument with its number of songs, for the filters beside the library.
pub fn facets(viewer: Viewer) -> Value {
    #[derive(Serialize)]
    struct Group {
        name: String,
        tags: Vec<Value>,
    }
    let seen = seen_by(viewer);
    let mut groups: Vec<Group> = vec![];
    for (group, tag) in db::all(&format!("SELECT t.name, g.color, g.name AS grp, count(*) AS n FROM song_tags st JOIN tags t ON t.id = st.tag_id
        JOIN songs s ON s.id = st.song_id LEFT JOIN tag_groups g ON g.id = t.group_id WHERE {seen} GROUP BY t.id ORDER BY g.position IS NULL, g.position, n DESC, t.name"), [], |r| {
        Ok((r.get::<_, Option<String>>(2)?.unwrap_or_else(|| "Ostatné".into()), json!({ "name": r.get::<_, String>(0)?, "color": r.get::<_, Option<String>>(1)?, "n": r.get::<_, i64>(3)? })))
    }) {
        if groups.last().is_none_or(|g| g.name != group) {
            groups.push(Group { name: group, tags: vec![] });
        }
        groups.last_mut().unwrap().tags.push(tag);
    }
    let bpm = tempos();
    let ids: Vec<i64> = bpm.keys().copied().collect();
    let mut n = [0; 5];
    if !ids.is_empty() {
        for id in db::all(&format!("SELECT s.id FROM songs s WHERE s.id IN ({}) AND {seen}", db::list(&ids)), [], |r| r.get::<_, i64>(0)) {
            n[tempo::TEMPOS.iter().position(|t| t.id == tempo::band(bpm[&id]).id).unwrap()] += 1;
        }
    }
    let tempos: Vec<Value> = tempo::TEMPOS.iter().enumerate().filter(|(i, _)| n[*i] > 0).map(|(i, t)| json!({ "name": t.id, "label": t.label, "range": tempo::range(i), "n": n[i] })).collect();
    json!({
        "tags": groups,
        "difficulties": named(&format!("SELECT s.difficulty AS name, count(*) AS n FROM songs s WHERE s.difficulty IS NOT NULL AND {seen} GROUP BY 1
            ORDER BY CASE difficulty WHEN 'easy' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END")),
        "instruments": named(&format!("SELECT i.name, count(*) AS n FROM song_instruments si JOIN instruments i ON i.id = si.instrument_id JOIN songs s ON s.id = si.song_id
            WHERE {seen} GROUP BY i.id ORDER BY n DESC")),
        "tempos": tempos
    })
}
/// `[{ name, n }]`, the fullest first
pub fn categories(viewer: Viewer) -> Value {
    named(&format!("SELECT c.name, count(s.id) AS n FROM categories c LEFT JOIN songs s ON s.category_id = c.id AND {} GROUP BY c.id HAVING n > 0 ORDER BY n DESC", seen_by(viewer))).into()
}

/// A whole song as its page shows it.
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Song {
    #[serde(flatten)]
    pub item: SongListItem,
    pub content: String,
    pub lyrics: String,
    pub capo: i64,
    pub youtube: Option<String>,
    pub created: String,
    pub modified: String,
    pub owner: Option<String>,
    pub capo_alt: Option<i64>,
    pub songbooks: Vec<String>,
}
/// Whole songs, most opened first: these ids, or with None every song this viewer sees.
pub fn songs(viewer: Viewer, ids: Option<&[i64]>) -> Vec<Song> {
    if ids.is_some_and(<[i64]>::is_empty) {
        return vec![];
    }
    let only = ids.map_or(String::new(), |ids| format!("AND s.id IN ({})", db::list(ids)));
    let mut rows = db::all(&format!("SELECT {COLUMNS}, s.content, s.capo, s.capo_alt, s.youtube, s.created, s.modified, u.name AS owner {FROM} LEFT JOIN users u ON u.id = s.owner_id
        WHERE {} {only} {ORDER}", seen_by(viewer)), [], |r| {
        let (item, lyrics) = item(r)?;
        Ok(Song { item, lyrics, content: r.get(10)?, capo: r.get(11)?, capo_alt: r.get(12)?, youtube: r.get(13)?, created: r.get(14)?, modified: r.get(15)?, owner: r.get(16)?, songbooks: vec![] })
    });
    decorate(&mut rows, |r| &mut r.item);
    // the old songbooks list their songs as "chapter-id," in one text column
    // programmes of Masses are songbooks too, one a week: they would bury the real ones
    let programmes = programy();
    let mut books: BTreeMap<i64, Vec<String>> = BTreeMap::new();
    for (id, name, songs) in db::all("SELECT id, name, songs FROM songbooks WHERE public = 1 ORDER BY name", [], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?))) {
        if programmes.contains_key(&id) {
            continue;
        }
        let mut seen: Vec<i64> = re!(r"-(\d+)(?=,|$)", "g").all(&songs).filter_map(|m| m.get(1).parse().ok()).collect();
        seen.sort_unstable();
        seen.dedup();
        for id in seen {
            books.entry(id).or_default().push(name.clone());
        }
    }
    for r in &mut rows {
        r.songbooks = books.remove(&r.item.id).unwrap_or_default();
    }
    rows
}
pub fn song(id: i64, viewer: Viewer) -> Option<Song> {
    songs(viewer, Some(&[id])).pop()
}

/// Whether someone sees a song others do not: then their library and search are not kept in the phone.
pub fn sees_private(viewer: Viewer) -> bool {
    viewer.is_some() && db::one(&format!("SELECT 1 FROM songs s WHERE s.public = 0 AND {} LIMIT 1", seen_by(viewer)), [], |_| Ok(())).is_some()
}
/// Whether any of these songs is private.
pub fn any_private(ids: &[i64]) -> bool {
    !ids.is_empty() && db::one(&format!("SELECT 1 FROM songs WHERE public = 0 AND id IN ({}) LIMIT 1", db::list(ids)), [], |_| Ok(())).is_some()
}

/// The library page for an address: songs found by q and narrowed by the filters, with what the side panel lists.
pub fn library_page(ev: &Ev) -> Value {
    let q = js::trim(&ev.q("q").unwrap_or_default()).to_string();
    let filter = filter_of(ev);
    let viewer = ev.user.as_ref();
    let terms = terms_of(&q);
    let (sql, params) = narrowed(&terms, &filter, viewer);
    let songs: Vec<_> = items(&sql, &params, &terms).into_iter().map(|r| r.0).collect();
    json!({ "q": q, "filter": filter, "search": ev.search(), "total": songs.len(), "songs": songs, "categories": categories(viewer), "facets": facets(viewer) })
}
/// Every song with its lyrics, most opened first, and the side panel.
pub fn search_index(viewer: Viewer) -> Value {
    #[derive(Serialize)]
    struct Indexed {
        #[serde(flatten)]
        item: SongListItem,
        lyrics: String,
    }
    let songs: Vec<_> = items(&format!("WHERE {} {ORDER}", seen_by(viewer)), &[], &[]).into_iter().map(|(item, lyrics)| Indexed { item, lyrics }).collect();
    json!({ "songs": songs, "categories": categories(viewer), "facets": facets(viewer) })
}
/// The song Nastavenia shows as the example card: the most opened public one that has every part a card can hide.
pub fn preview_song() -> Option<SongListItem> {
    items(&format!("WHERE s.public = 1 AND s.artist IS NOT NULL AND s.difficulty IS NOT NULL AND s.category_id IS NOT NULL
        AND EXISTS (SELECT 1 FROM song_tags st WHERE st.song_id = s.id) AND EXISTS (SELECT 1 FROM song_instruments si WHERE si.song_id = s.id)
        {ORDER} LIMIT 1"), &[], &[]).pop().map(|r| r.0)
}

//! Port of lib/server/manager.ts: the songbooks, one songbook with its songs, the songbook as it goes to paper, and what
//! changed lately (Prehľad).
use std::collections::HashMap;

use serde::Serialize;

use crate::db;
use crate::js;
use crate::re;
use crate::shared::engine::transpose_content;
use crate::shared::key::steps_to;
use crate::shared::song_list::unique;
use crate::songbook_keys::songbook_keys;
use crate::songs::{SongListItem, Viewer, decorate_ids};

#[derive(Serialize)]
pub struct Person {
    pub username: String,
    pub name: String,
}

/// A songbook on the list of Prehľad, as the database has its columns, with its owner and the number of chapters.
#[derive(Serialize)]
pub struct BookRow {
    pub id: i64,
    pub name: String,
    pub description: String,
    pub categories: String,
    pub song_count: i64,
    pub public: i64,
    pub modified: Option<String>,
    pub username: Option<String>,
    pub owner: Option<Person>,
    pub chapters: usize,
}

/// The first word of a name: what a page shows of a person.
fn first_name(name: Option<String>) -> String {
    js::trim(&name.unwrap_or_default()).split(js::is_space).next().unwrap_or("").to_string()
}

pub fn songbooks() -> Vec<BookRow> {
    db::all(
        "SELECT b.id, b.name, b.description, b.categories,
           -- the songs this site has, each once: the old count includes songs of other categories and repeats
           (SELECT count(*) FROM songs s WHERE s.public = 1 AND ',' || b.songs || ',' LIKE '%-' || s.id || ',%') AS song_count, b.public, b.modified, u.username, u.name AS owner
         FROM songbooks b LEFT JOIN users u ON u.id = b.owner_id ORDER BY b.modified DESC",
        [],
        |r| {
            let categories: String = r.get(3)?;
            let username: Option<String> = r.get(7)?;
            let owner_name: Option<String> = r.get(8)?;
            Ok(BookRow {
                id: r.get(0)?,
                name: r.get(1)?,
                description: r.get(2)?,
                chapters: categories.split(',').filter(|c| !js::trim(c).is_empty()).count(),
                categories,
                song_count: r.get(4)?,
                public: r.get(5)?,
                modified: r.get(6)?,
                owner: username.clone().filter(|u| !u.is_empty()).map(|u| Person { username: u, name: first_name(owner_name) }),
                username,
            })
        },
    )
}

/// A song in a songbook, with the key it is played in there.
#[derive(Serialize, Clone)]
pub struct KeyedSong {
    #[serde(flatten)]
    pub item: SongListItem,
    pub key: Option<String>,
}
#[derive(Serialize)]
pub struct Chapter {
    pub name: String,
    pub songs: Vec<KeyedSong>,
}
/// One songbook with its songs in the songbook's order, grouped by chapter.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Book {
    pub id: i64,
    pub name: String,
    pub description: String,
    pub modified: Option<String>,
    pub owner_id: Option<i64>,
    pub owner: Option<String>,
    pub chapters: Vec<Chapter>,
}

/// One songbook with its songs grouped by chapter ("1-Name,2-Other" and "1-52,2-60,"); None when it is not public.
pub fn songbook(id: i64, viewer: Viewer) -> Option<Book> {
    let (b_id, name, description, categories, songs, modified, owner_id, username, owner_name) = db::one(
        "SELECT b.id, b.name, b.description, b.categories, b.songs, b.modified, b.owner_id, u.username, u.name AS owner
         FROM songbooks b LEFT JOIN users u ON u.id = b.owner_id WHERE b.id = ? AND b.public = 1",
        [id],
        |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, String>(3)?, r.get::<_, String>(4)?, r.get::<_, Option<String>>(5)?, r.get::<_, Option<i64>>(6)?, r.get::<_, Option<String>>(7)?, r.get::<_, Option<String>>(8)?)),
    )?;
    let pairs: Vec<(i64, i64)> = re!(r"[,;\s]+")
        .split(&songs)
        .into_iter()
        .filter_map(|x| {
            let m = re!(r"^(\d+)-(\d+)$").find(x)?;
            Some((m.get(1).parse().ok()?, m.get(2).parse().ok()?))
        })
        .collect();
    let keys = songbook_keys(b_id);
    let by_id: HashMap<i64, KeyedSong> = decorate_ids(&pairs.iter().map(|p| p.1).collect::<Vec<_>>(), viewer)
        .into_iter()
        .map(|s| (s.id, KeyedSong { key: keys.get(&s.id).cloned(), item: s }))
        .collect();
    let mut names: HashMap<i64, String> = HashMap::new();
    for c in categories.split(',') {
        if let Some(m) = re!(r"^(\d+)-(.*)$").find(js::trim(c)) {
            names.insert(m.get(1).parse().unwrap_or(0), js::trim(m.get(2)).to_string());
        }
    }
    let mut chapters: Vec<Chapter> = vec![];
    for (ch, sid) in pairs {
        // a song the site no longer lists is left out
        let Some(s) = by_id.get(&sid) else { continue };
        let name = names.get(&ch).cloned().unwrap_or_default();
        if chapters.last().is_none_or(|c| c.name != name) {
            chapters.push(Chapter { name, songs: vec![] });
        }
        chapters.last_mut().unwrap().songs.push(s.clone());
    }
    Some(Book {
        id: b_id,
        name,
        description: js::trim(&description).to_string(),
        modified,
        owner_id,
        owner: username.filter(|u| !u.is_empty()).map(|_| first_name(owner_name)),
        chapters,
    })
}

/// A song as it goes to paper: its text and chords, in the songbook's key.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Sheet {
    pub id: i64,
    pub title: String,
    pub artist: Option<String>,
    pub content: String,
    pub lyrics: String,
    pub capo: i64,
    pub capo_alt: Option<i64>,
}
/// A songbook as it goes to paper: each song once, in the songbook's order.
#[derive(Serialize)]
pub struct Sheets {
    pub id: i64,
    pub name: String,
    pub description: String,
    pub private: bool,
    pub songs: Vec<Sheet>,
}

/// The text of a song as the database has it.
struct Text {
    content: String,
    lyrics: String,
    capo: i64,
    capo_alt: Option<i64>,
}

// zero-width characters from the old site split words in printed PDFs ("neboj\u200d\u200dte")
fn visible(t: &str) -> String {
    t.chars().filter(|c| !matches!(c, '\u{200b}'..='\u{200d}' | '\u{2060}' | '\u{feff}')).collect()
}

/// A songbook's songbook as it goes to paper (lib/spevnik.ts sheetsOf).
pub fn songbook_sheets(id: i64, viewer: Viewer) -> Option<Sheets> {
    let book = songbook(id, viewer)?;
    let order = unique(book.chapters.iter().flat_map(|c| c.songs.iter().cloned()).collect(), |s| s.item.id);
    let ids: Vec<i64> = order.iter().map(|s| s.item.id).collect();
    let text: HashMap<i64, Text> = db::all(
        &format!("SELECT id, content, lyrics, capo, capo_alt FROM songs WHERE id IN ({})", if ids.is_empty() { "NULL".into() } else { db::list(&ids) }),
        [],
        |r| Ok((r.get::<_, i64>(0)?, Text { content: r.get(1)?, lyrics: r.get(2)?, capo: r.get(3)?, capo_alt: r.get(4)? })),
    )
    .into_iter()
    .collect();
    Some(Sheets {
        id: book.id,
        name: book.name,
        description: book.description,
        private: order.iter().any(|s| !s.item.public),
        songs: order
            .iter()
            .map(|s| {
                let t = text.get(&s.item.id);
                let raw = t.map_or("", |t| t.content.as_str());
                // the steps as the song page reads them, from the text as it is stored
                let steps = s.key.as_deref().filter(|k| !k.is_empty()).and_then(|k| steps_to(raw, k));
                let content = match steps {
                    Some(steps) if steps != 0 => transpose_content(raw, steps),
                    _ => raw.to_string(),
                };
                Sheet {
                    id: s.item.id,
                    title: s.item.title.clone(),
                    artist: s.item.artist.clone(),
                    content: visible(&content),
                    lyrics: visible(t.map_or("", |t| t.lyrics.as_str())),
                    capo: t.map_or(0, |t| t.capo),
                    capo_alt: t.and_then(|t| t.capo_alt),
                }
            })
            .collect(),
    })
}

// ---- Prehľad: what happened, newest first ----

#[derive(Serialize)]
pub struct FeedRow {
    pub who: Person,
    pub what: String,
    pub sub: Option<String>,
    pub time: String,
}
#[derive(Serialize)]
pub struct FeedDay {
    pub day: String,
    pub rows: Vec<FeedRow>,
}

const DAYS: [&str; 7] = ["nedeľa", "pondelok", "utorok", "streda", "štvrtok", "piatok", "sobota"];
fn day_label(iso: &str) -> String {
    let n = js::parse_day(js::slice16(iso, 0, 10)).unwrap_or(0);
    let (y, m, d) = js::date(n);
    format!("{} {d}. {m}. {y}", DAYS[js::weekday(n) as usize])
}

// "Added 'Sleep Louder' by Dom Louis", "Edited 'X' - Y", "Wishlisted 'X' - Y"
fn title_of(desc: &str) -> (String, Option<String>) {
    match re!(r"'(.+)'(?: by | - )?(.*)$").find(desc) {
        Some(m) => (js::trim(m.get(1)).to_string(), Some(js::trim(m.get(2)).to_string()).filter(|a| !a.is_empty())),
        None => (desc.to_string(), None),
    }
}
fn quote(t: &str) -> String {
    format!("„{t}“")
}
fn few(titles: &[String]) -> String {
    let mut s = titles.iter().take(3).cloned().collect::<Vec<_>>().join(", ");
    if titles.len() > 3 {
        s += &format!(" a {} ďalšie", titles.len() - 3);
    }
    s
}

// nouns, not verbs: Slovak past tense would have to guess everyone's gender
fn phrase(kind: &str, items: &[String]) -> (String, Option<String>) {
    let n = items.len();
    let (title, artist) = title_of(&items[0]);
    let titles: Vec<String> = items.iter().map(|d| title_of(d).0).collect();
    let mut unique_titles: Vec<String> = vec![];
    for t in &titles {
        if !unique_titles.contains(t) {
            unique_titles.push(t.clone());
        }
    }
    match kind {
        "add" if n > 1 => (format!("{n} nových piesní"), Some(few(&titles))),
        "add" => (format!("nová pieseň {}", quote(&title)), artist),
        "edit" if n > 1 => (format!("úpravy {n} piesní"), Some(few(&unique_titles))),
        "edit" => (format!("úprava {}", quote(&title)), artist),
        "delete" => (if n > 1 { format!("{n} zmazaných piesní") } else { format!("zmazaná {}", quote(&title)) }, (n > 1).then(|| few(&titles))),
        "wishlist_add" if n > 1 => (format!("{n} prianí do wishlistu"), Some(few(&titles))),
        "wishlist_add" => (format!("prianie {}", quote(&title)), artist),
        "Edited songbook" => (
            format!("úprava spevníka {}", re!(r"^User \S+ edited songbook ").replace(&items[0], |_| String::new())),
            (n > 1).then(|| format!("{n}× za deň")),
        ),
        "new_user" => ("nový člen skupiny".into(), None),
        "Anketa" => ("vyplnená anketa".into(), None),
        other => (other.to_string(), None),
    }
}

/// What happened, newest day first; a run of the same action by the same person is one row.
pub fn feed(days: usize) -> Vec<FeedDay> {
    let people: HashMap<String, Person> = db::all("SELECT username, name FROM users", [], |r| Ok((r.get::<_, String>(0)?, r.get::<_, Option<String>>(1)?)))
        .into_iter()
        .map(|(u, n)| (u.clone(), Person { username: u, name: first_name(n) }))
        .collect();
    let rows = db::all("SELECT username, type, time, description FROM activity ORDER BY time DESC LIMIT 600", [], |r| {
        Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, String>(3)?))
    });
    let mut out: Vec<FeedDay> = vec![];
    // the run being collected: its day, who, what, the descriptions (newest first) and the time of its newest row
    let mut run: Option<(String, String, String, Vec<String>, String)> = None;
    for (username, kind, time, description) in rows {
        let day = js::slice16(&time, 0, 10).to_string();
        if let Some(r) = run.as_mut() {
            let same_run = r.0 == day && r.1 == username && (r.2 == kind || (r.2 == "edit" && kind == "add" && title_of(r.3.last().unwrap()).0 == title_of(&description).0));
            if same_run {
                // an edit right after adding the same song belongs to the add
                if r.2 != kind {
                    r.2 = "add".into();
                    r.3 = vec![description];
                } else {
                    r.3.push(description);
                }
                continue;
            }
        }
        close(run.take(), &mut out, &people);
        if out.len() >= days && out.last().map(|d| d.day.as_str()) != Some(day_label(&day).as_str()) {
            break;
        }
        run = Some((day, username, kind, vec![description], time));
    }
    close(run.take(), &mut out, &people);
    out.truncate(days);
    out
}

fn close(run: Option<(String, String, String, Vec<String>, String)>, out: &mut Vec<FeedDay>, people: &HashMap<String, Person>) {
    let Some((day, username, kind, mut items, time)) = run else { return };
    items.reverse();
    let (what, sub) = phrase(&kind, &items);
    let who = people.get(&username).map_or_else(|| Person { username: username.clone(), name: username.clone() }, |p| Person { username: p.username.clone(), name: p.name.clone() });
    let label = day_label(&day);
    if out.last().is_none_or(|d| d.day != label) {
        out.push(FeedDay { day: label.clone(), rows: vec![] });
    }
    out.last_mut().unwrap().rows.push(FeedRow { who, what, sub, time: js::slice16(&time, 11, 16).to_string() });
}

//! Port of lib/server/spevnik.ts: what the phone downloads of the songbook, and the version that tells it when to.
use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use std::rc::Rc;

use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD as B64};
use serde_json::{Value, json};
use sha1::{Digest, Sha1};

use crate::auth::{User, can_edit};
use crate::db;
use crate::js;
use crate::kontrola::queue;
use crate::manager::{BookRow, feed, songbook, songbooks};
use crate::program::{program, zoznam_programov};
use crate::program_store::programy;
use crate::shared::parts::default_part;
use crate::shared::program::den::plus_dni;
use crate::shared::program::typy::kam_sa_hodi;
use crate::song_notes::{my_instruments, notes_of};
use crate::song_sources::sources_of;
use crate::songbook_keys::songbook_keys;
use crate::songs::{self, categories, facets, preview_song};
use crate::spolocenstva::{kam_patria, upravi_spevnik};
use crate::subor::{dnes, stamp};
use crate::zaradenie::piesne;

/// The shape of what the phone keeps. Another number makes every phone download the songbook again.
pub const FORMAT: i64 = 1;
/// every file the songbook is made from, next to the database; the day too, the programmes are sorted by it
const FILES: [&str; 6] = ["song-notes.json", "zaradenie.json", "programy.json", "songbook-keys.json", "song-sources.json", "spolocenstva.json"];

/// What the phone downloads of the songbook: these songs, or all of them (`None`), each with its sources, its place in a
/// programme and its notes.
pub fn whole_songs(ids: Option<&[i64]>) -> Vec<Value> {
    let kam: HashMap<i64, (String, bool)> = piesne(None, ids).into_iter().map(|p| (p.id, (kam_sa_hodi(&p.kam), p.potvrdene))).collect();
    songs::songs(None, ids)
        .into_iter()
        .map(|s| {
            let id = s.item.id;
            let hodi = kam.get(&id).map_or(Value::Null, |(na, potvrdene)| json!({ "na": na, "potvrdene": potvrdene }));
            let mut v = js::value(&s);
            let o = v.as_object_mut().expect("song");
            o.insert("sources".into(), sources_of(id));
            o.insert("hodiSa".into(), hodi);
            o.insert("notes".into(), js::value(notes_of(id)));
            v
        })
        .collect()
}

/// Prehľad: the programmes, the songbooks and what changed lately.
pub fn manager_page() -> Value {
    let programmes = zoznam_programov();
    let ids: HashSet<i64> = programmes.iter().filter_map(|p| p["id"].as_i64()).collect();
    let books: Vec<BookRow> = songbooks().into_iter().filter(|b| !ids.contains(&b.id)).collect();
    let all_ids: Vec<i64> = books.iter().map(|b| b.id).chain(ids.iter().copied()).collect();
    let kam = kam_patria(&all_ids);
    let with_kam = |mut v: Value, id: i64| {
        v.as_object_mut().expect("book").insert("kam".into(), kam.get(&id).cloned().unwrap_or(Value::Null));
        v
    };
    json!({
        "books": books.iter().map(|b| with_kam(js::value(b), b.id)).collect::<Vec<_>>(),
        "programy": programmes.into_iter().map(|p| { let id = p["id"].as_i64().unwrap_or(0); with_kam(p, id) }).collect::<Vec<_>>(),
        "days": feed(5),
    })
}

/// Everything but the songs: what the phone shows of the library, the songbooks and Prehľad.
pub fn frame() -> Value {
    // the programme of a Mass or of worship is a songbook too; a month after its day the phone lets it go
    let p = programy();
    let since = plus_dni(&dnes(), -30);
    let books: Vec<BookRow> = songbooks()
        .into_iter()
        .filter(|b| b.public != 0 && !(p.get(&b.id).map_or("9", |x| x.den.as_str()) < since.as_str()))
        .collect();
    let kam = kam_patria(&books.iter().map(|b| b.id).collect::<Vec<_>>());
    let kept: Vec<Value> = books
        .iter()
        .filter_map(|b| songbook(b.id, None).map(|x| (b.id, x)))
        .map(|(id, x)| {
            let chapters: Vec<Value> = x.chapters.iter().map(|c| json!({ "name": c.name, "songs": c.songs.iter().map(|s| s.item.id).collect::<Vec<_>>() })).collect();
            let mut v = js::value(&x);
            let o = v.as_object_mut().expect("songbook");
            o.insert("chapters".into(), Value::Array(chapters));
            o.insert("keys".into(), js::value(&*songbook_keys(id)));
            o.insert("kam".into(), kam.get(&id).cloned().unwrap_or(Value::Null));
            o.insert("program".into(), program(id, None).unwrap_or(Value::Null));
            v
        })
        .collect();
    json!({
        "categories": categories(None),
        "facets": facets(None),
        "manager": manager_page(),
        "preview": preview_song().map(|s| s.id),
        "books": kept,
    })
}

/// The hash the phone compares: the first eight characters of the SHA-1 of the JSON, as the old site makes it.
fn hash(v: &Value) -> String {
    let mut v = v.clone();
    js::settle(&mut v);
    B64.encode(Sha1::digest(js::stringify(&v)))[..8].to_string()
}

struct Versions {
    v: String,
    songs: Vec<(i64, String)>,
    frame: Value,
}
thread_local!(static LAST: RefCell<Option<(String, Rc<Versions>)>> = const { RefCell::new(None) });

/// The version of the whole songbook and of each song, worked out again only after something was saved.
fn versions() -> Rc<Versions> {
    let mut parts = vec![FORMAT.to_string(), dnes(), stamp(db::file())];
    parts.extend(FILES.iter().map(|f| stamp(&db::beside(f))));
    let key = parts.join("|");
    if let Some((k, v)) = LAST.with_borrow(Clone::clone) {
        if k == key {
            return v;
        }
    }
    let songs: Vec<(i64, String)> = whole_songs(None).iter().map(|s| (s["id"].as_i64().unwrap_or(0), hash(s))).collect();
    let frame = frame();
    let made = Rc::new(Versions { v: hash(&json!([FORMAT, songs, frame])), songs, frame });
    LAST.with_borrow_mut(|l| *l = Some((key, made.clone())));
    made
}

/// The version alone: goes with every batch of songs, so the phone sees when they are newer than its list.
pub fn songbook_version() -> String {
    versions().v.clone()
}

/// Who is signed in, as the phone needs it: what its pages say more than everyone's.
fn me(user: Option<&User>) -> Value {
    let Some(u) = user else { return Value::Null };
    let songs: Vec<i64> = if u.admin {
        vec![]
    } else {
        db::all("SELECT id, owner_id FROM songs WHERE public = 1 AND owner_id = ?", [u.id], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, Option<i64>>(1)?)))
            .into_iter()
            .filter(|(_, owner)| can_edit(Some(u), *owner))
            .map(|(id, _)| id)
            .collect()
    };
    let books: Vec<i64> = if u.admin {
        vec![]
    } else {
        db::all("SELECT id, owner_id FROM songbooks WHERE public = 1", [], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, Option<i64>>(1)?)))
            .into_iter()
            .filter(|(id, owner)| upravi_spevnik(Some(u), *owner, *id))
            .map(|(id, _)| id)
            .collect()
    };
    json!({
        "name": u.name,
        "part": default_part(&my_instruments(Some(u.id))),
        "admin": u.admin,
        "seesPrivate": songs::sees_private(Some(u)),
        "songs": songs,
        "books": books,
        "checks": queue(u),
    })
}

/// What the phone asks at every opening: the version, who is signed in, and when it has another version, what to download.
pub fn state(user: Option<&User>, has: Option<&str>) -> Value {
    let v = versions();
    let mut out = json!({ "v": v.v, "me": me(user) });
    if has != Some(v.v.as_str()) {
        let o = out.as_object_mut().expect("state");
        o.insert("songs".into(), json!(v.songs));
        o.insert("frame".into(), v.frame.clone());
    }
    out
}

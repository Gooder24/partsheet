//! Port of lib/server/zaradenie.ts: where each song fits, what a person said of it, and the computer's guess for the rest.
use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use serde::{Deserialize, Serialize};

use crate::auth::User;
use crate::ev::Form;
use crate::shared::engine;
use crate::shared::key::key_of;
use crate::shared::program::den::bez;
use crate::shared::program::odhad::{NaOdhad, ma_aleluja, odhad, zhoda_s_misalom};
use crate::shared::program::typy::{CASTI, OBDOBIA, ORD, Piesen, ROLY, TEMY, Tabulka, Zaradenie, je_kluc};
use crate::song_notes::tempos;
use crate::songs::Viewer;
use crate::subor::{Subor, now};
use crate::{db, js, re};

// What a person saved is in data/zaradenie.json next to the database, { "<song id>": Zaradenie & { kto, kedy } }, which
// the sync never touches. Under it lies zaradenie.json beside this file: the 433 songs sorted once by a computer. Any
// other song is guessed from its words (shared/program/odhad.rs).
const CLOVEK: Subor = Subor { name: "zaradenie.json", empty: "{}" };

#[derive(Deserialize)]
struct Zaklad {
    #[serde(flatten)]
    kam: Zaradenie,
    potvrdene: bool,
    #[serde(default)]
    dvojniky: Vec<i64>,
}
thread_local! {
    static ZAKLAD: &'static HashMap<i64, Zaklad> = Box::leak(Box::new(
        serde_json::from_str::<HashMap<String, Zaklad>>(include_str!("../../web/src/lib/server/zaradenie.json"))
            .expect("zaradenie.json")
            .into_iter()
            .map(|(k, z)| (k.parse::<i64>().expect("song id"), z))
            .collect(),
    ));
}
fn zaklad() -> &'static HashMap<i64, Zaklad> {
    ZAKLAD.with(|z| *z)
}
fn clovek() -> Rc<HashMap<i64, Zaradenie>> {
    CLOVEK.look(|v| {
        v.as_object()
            .into_iter()
            .flatten()
            .filter_map(|(k, z)| Some((js::integer(k)?, serde_json::from_value::<Zaradenie>(z.clone()).unwrap_or_else(|e| panic!("zaradenie.json {k}: {e}")))))
            .collect::<HashMap<_, _>>()
    })
}

/// A song's first chord in Slovak notation (H, B), whatever the song writes.
pub fn slovenska_tonina(content: &str) -> Option<String> {
    let k = key_of(content, 0)?;
    if !engine::international(content) {
        return Some(k);
    }
    Some(if let Some(rest) = k.strip_prefix("Bb") {
        format!("B{rest}")
    } else if let Some(rest) = k.strip_prefix('B') {
        format!("H{rest}")
    } else {
        k
    })
}

/// The first line long enough to say something, without the stanza's number and repeat signs.
fn zaciatok(lyrics: &str) -> String {
    lyrics
        .split('\n')
        .map(|l| {
            let l = re!(r"^\s*(®|R|\d+)\s*[.:)]\s*").replace(l, |_| String::new());
            js::trim(&re!(r"\/?:|:\/?", "g").sub(&l, "")).to_string()
        })
        .find(|l| js::len16(l) > 12)
        .map_or(String::new(), |l| js::slice16(&l, 0, 64).to_string())
}

struct Riadok {
    id: i64,
    title: String,
    artist: Option<String>,
    content: String,
    lyrics: String,
    modified: String,
    needs_review: bool,
    public: bool,
    owner_id: Option<i64>,
}
/// What is read from the words (key, opening line, guess) is kept until the song changes.
struct Vypocet {
    odtlacok: String,
    key: Option<String>,
    zaciatok: String,
    aleluja: bool,
    odhad: Zaradenie,
}
thread_local! {
    static VYPOCTY: RefCell<HashMap<i64, Rc<Vypocet>>> = RefCell::default();
}
fn vypocet(r: &Riadok, tags: &[String], tempo: Option<i64>) -> Rc<Vypocet> {
    let odtlacok = format!("{}|{}|{}|{}|{}", r.modified, r.title, js::len16(&r.content), tags.join(","), tempo.map_or("null".to_string(), |t| t.to_string()));
    if let Some(mam) = VYPOCTY.with_borrow(|v| v.get(&r.id).filter(|m| m.odtlacok == odtlacok).cloned()) {
        return mam;
    }
    let x = Rc::new(Vypocet {
        odhad: odhad(&NaOdhad { title: &r.title, artist: r.artist.as_deref(), lyrics: &r.lyrics, tags, tempo }),
        key: slovenska_tonina(&r.content),
        zaciatok: zaciatok(&r.lyrics),
        aleluja: ma_aleluja(&format!("{} {}", r.title, r.lyrics)),
        odtlacok,
    });
    VYPOCTY.with_borrow_mut(|v| v.insert(r.id, x.clone()));
    x
}

/// Every song a programme may hold, with where it fits: the public ones, and the viewer's own private ones marked as
/// such. `ids` narrows it.
pub fn piesne(viewer: Viewer, ids: Option<&[i64]>) -> Vec<Piesen> {
    if ids.is_some_and(<[i64]>::is_empty) {
        return vec![];
    }
    let only = ids.map_or(String::new(), |ids| format!("AND id IN ({})", db::list(ids)));
    let rows = db::all(
        &format!("SELECT id, title, artist, content, lyrics, modified, needs_review, public, owner_id FROM songs WHERE (public = 1 OR owner_id = ?) AND nsfw = 0 {only} ORDER BY id"),
        [viewer.map(|u| u.id)],
        |r| {
            Ok(Riadok {
                id: r.get(0)?,
                title: r.get(1)?,
                artist: r.get(2)?,
                content: r.get(3)?,
                lyrics: r.get(4)?,
                modified: r.get(5)?,
                needs_review: r.get::<_, i64>(6)? != 0,
                public: r.get::<_, i64>(7)? != 0,
                owner_id: r.get(8)?,
            })
        },
    );
    let tag_only = ids.map_or(String::new(), |ids| format!(" WHERE st.song_id IN ({})", db::list(ids)));
    let mut tags: HashMap<i64, Vec<String>> = HashMap::new();
    for (id, name) in db::all(&format!("SELECT st.song_id, t.name FROM song_tags st JOIN tags t ON t.id = st.tag_id{tag_only}"), [], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?))) {
        tags.entry(id).or_default().push(name);
    }
    let bpm = tempos();
    let ulozene = clovek();
    // the same song entered twice: the listed ones, and any two with one title and one first line
    let kluc = |r: &Riadok| format!("{}|{}", bez(&r.title), bez(&zaciatok(&r.lyrics)));
    let mut rovnake: HashMap<String, Vec<i64>> = HashMap::new();
    for r in &rows {
        rovnake.entry(kluc(r)).or_default().push(r.id);
    }
    rows.iter()
        .map(|r| {
            let v = vypocet(r, tags.get(&r.id).map_or(&[], Vec::as_slice), bpm.get(&r.id).copied());
            let z = zaklad().get(&r.id);
            let clovek = ulozene.get(&r.id);
            let kam = clovek.or(z.map(|z| &z.kam)).unwrap_or(&v.odhad);
            let mut dvojniky: Vec<i64> = vec![];
            let zhodne = rovnake.get(&kluc(r)).map_or(&[][..], Vec::as_slice);
            for x in z.map_or(&[][..], |z| z.dvojniky.as_slice()).iter().chain(zhodne) {
                if *x != r.id && !dvojniky.contains(x) {
                    dvojniky.push(*x);
                }
            }
            Piesen {
                id: r.id,
                title: js::trim(&r.title).to_string(),
                artist: js::trim(r.artist.as_deref().unwrap_or("")).to_string(),
                key: v.key.clone(),
                kam: kam.clone(),
                potvrdene: clovek.is_some() || z.is_some_and(|z| z.potvrdene),
                na_kontrolu: r.needs_review,
                zaciatok: v.zaciatok.clone(),
                aleluja: v.aleluja,
                zhoda: zhoda_s_misalom(kam.ord.as_deref(), &r.lyrics),
                dvojniky,
                sukromna: !r.public,
                moja: viewer.is_some_and(|u| u.admin || r.owner_id == Some(u.id)),
            }
        })
        .collect()
}

/// Where one song fits and whether a person said so; None for a song that is not there, is private to someone else or 18+.
pub fn zaradenie_piesne(song: i64, viewer: Viewer) -> Option<(Piesen, bool)> {
    let p = piesne(viewer, Some(&[song])).into_iter().next()?;
    Some((p, clovek().contains_key(&song)))
}

#[derive(Serialize)]
struct Ulozene<'a> {
    #[serde(flatten)]
    z: &'a Zaradenie,
    kto: &'a str,
    kedy: String,
}
/// Saves where a song fits; null gives it back to the computer.
pub fn save_zaradenie(user: &User, song: i64, z: Option<Zaradenie>) {
    let mut all = CLOVEK.read();
    let book = all.as_object_mut().expect("zaradenie.json");
    match z {
        Some(z) => {
            book.insert(song.to_string(), js::value(Ulozene { z: &z, kto: &user.username, kedy: now() }));
        }
        None => {
            book.shift_remove(&song.to_string());
        }
    }
    CLOVEK.write(&all);
}

/// The form of "Hodí sa na" as a Zaradenie; the order of casti, chvaly and temy is the order they were picked in.
pub fn clean_zaradenie(form: &Form) -> Zaradenie {
    let zoznam = |name: &str, co: Tabulka, max: usize| -> Vec<String> {
        let mut seen: Vec<&str> = vec![];
        for x in form.text(name).split(',') {
            if !seen.contains(&x) {
                seen.push(x);
            }
        }
        seen.into_iter().filter(|x| je_kluc(co, x)).take(max).map(String::from).collect()
    };
    let zivost = js::number(form.text("zivost")).trunc();
    Zaradenie {
        ord: form.get("ord").filter(|o| je_kluc(ORD, o)).map(String::from),
        casti: zoznam("casti", CASTI, 5),
        obdobia: zoznam("obdobia", OBDOBIA, 6),
        temy: zoznam("temy", TEMY, 5),
        chvaly: zoznam("chvaly", ROLY, 5),
        zivost: if (1.0..=5.0).contains(&zivost) { zivost as i64 } else { 3 },
        omsa: form.text("omsa") == "on",
        adoracia: form.text("adoracia") == "on",
        liturgicka: form.text("liturgicka") == "on",
        poznamka: js::slice16(&js::one_line(form.text("poznamka")), 0, 200).to_string(),
    }
}

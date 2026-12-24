//! Port of lib/server/zoznam.ts: the catalogue at /zoznam, rows of data/zoznam.sqlite together with the songbook's songs,
//! what people change in them and the XP they get for it. A row tied to a song has the song's own state (Hotové, Na
//! kontrolu); any other has what a person or the source gave it. Someone who may not see a song sees its row as if it were
//! not in the songbook.
use std::cell::{OnceCell, RefCell};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::panic::{AssertUnwindSafe, catch_unwind};

use rusqlite::types::Value as Sql;
use rusqlite::{Row, params, params_from_iter};
use serde::Serialize;
use serde_json::{Value, json};

use crate::auth::{User, can_edit};
use crate::edit::set_checked;
use crate::ev::Ev;
use crate::shared::zoznam::*;
use crate::zoznam_db::{all, is, naraz, one, run, sparuj_znova};
use crate::{db, js, re};

// ---- rows ----

struct Db {
    key: String,
    pozicia: Option<i64>,
    title: String,
    artist: String,
    trvanie: Option<i64>,
    spotify_id: Option<String>,
    in_spotify: bool,
    yt_id: Option<String>,
    zaklad: Stav,
    poznamka: Option<String>,
    len_clen: bool,
    song_id: Option<i64>,
    stav: Option<Stav>,
    clen: Option<String>,
    sporny_od: Option<String>,
}
const RIADKY: &str = "SELECT p.key, p.pozicia, p.title, p.artist, p.trvanie_ms, COALESCE(r.spotify_id, p.spotify_id) AS spotify_id, p.in_spotify,
    COALESCE(r.yt_id, p.yt_id) AS yt_id, p.zaklad, COALESCE(r.poznamka, p.poznamka) AS poznamka, p.len_clen,
    CASE WHEN r.song_id = 0 THEN NULL ELSE COALESCE(r.song_id, p.song_id) END AS song_id, r.stav, r.clen, r.sporny_od
    FROM polozky p LEFT JOIN rucne r ON r.key = p.key WHERE p.aktivna = 1";
fn db_riadok(r: &Row) -> rusqlite::Result<Db> {
    Ok(Db {
        key: r.get(0)?,
        pozicia: r.get(1)?,
        title: r.get(2)?,
        artist: r.get(3)?,
        trvanie: r.get(4)?,
        spotify_id: r.get(5)?,
        in_spotify: r.get::<_, i64>(6)? != 0,
        yt_id: r.get(7)?,
        zaklad: Stav::of(&r.get::<_, String>(8)?).unwrap_or(Stav::None),
        poznamka: r.get(9)?,
        len_clen: r.get::<_, i64>(10)? != 0,
        song_id: r.get(11)?,
        stav: r.get::<_, Option<String>>(12)?.and_then(|s| Stav::of(&s)),
        clen: r.get(13)?,
        sporny_od: r.get(14)?,
    })
}
fn jeden(key: &str) -> Option<Db> {
    one(&format!("{RIADKY} AND p.key = ?"), [key], db_riadok)
}
impl Db {
    /// The recording people listen to: the video, else the Spotify track.
    fn nahravka(&self) -> Option<&str> {
        self.yt_id.as_deref().or(self.spotify_id.as_deref()).filter(|z| !z.is_empty())
    }
}

struct Song {
    id: i64,
    title: String,
    artist: Option<String>,
    youtube: Option<String>,
    public: bool,
    needs_review: bool,
    owner_id: Option<i64>,
    dark: bool,
}
type Songs = BTreeMap<i64, Song>;
fn songy() -> Songs {
    // `dark` is only in Dvorište's songbook: such a song is for someone signed in
    thread_local!(static MA_DARK: OnceCell<bool> = const { OnceCell::new() });
    let ma_dark = MA_DARK.with(|m| *m.get_or_init(|| db::all("PRAGMA table_info(songs)", [], |r| r.get::<_, String>("name")).iter().any(|c| c == "dark")));
    let yes = |r: &Row, i| r.get::<_, i64>(i).map(|n| n != 0);
    db::all(&format!("SELECT id, title, artist, youtube, public, needs_review, owner_id, {} FROM songs", if ma_dark { "dark" } else { "0 AS dark" }), [], |r| {
        Ok(Song { id: r.get(0)?, title: r.get(1)?, artist: r.get(2)?, youtube: r.get(3)?, public: yes(r, 4)?, needs_review: yes(r, 5)?, owner_id: r.get(6)?, dark: yes(r, 7)? })
    }).into_iter().map(|s| (s.id, s)).collect()
}
fn vidi(user: Option<&User>, s: &Song) -> bool {
    can_edit(user, s.owner_id) || (s.public && (user.is_some() || !s.dark))
}

#[derive(Serialize)]
pub struct RiadokPiesen {
    pub id: i64,
    pub upravi: bool,
    pub video: bool,
}
#[derive(Serialize)]
pub struct Riadok {
    pub key: String,
    pub pozicia: Option<i64>,
    pub title: String,
    pub artist: String,
    pub trvanie: Option<i64>,
    pub spotify: bool,
    #[serde(rename = "spotifyId")]
    pub spotify_id: Option<String>,
    pub yt: Option<String>,
    pub stav: Stav,
    pub poznamka: Option<String>,
    pub clen: Option<String>,
    /// the song in the songbook, when this person may see it
    pub piesen: Option<RiadokPiesen>,
}
impl Riadok {
    fn ma_video(&self) -> bool {
        self.yt.as_ref().is_some_and(|y| !y.is_empty())
    }
    fn volny(&self) -> bool {
        self.clen.as_ref().is_none_or(String::is_empty)
    }
}

/// The state a row shows: a song in the songbook has its own, unless someone marked it disputed or is working on it.
fn stav_riadku(rucny: Option<Stav>, zaklad: Stav, song: Option<&Song>) -> Stav {
    match song {
        None => rucny.unwrap_or(zaklad),
        Some(_) if rucny == Some(Stav::Edge) => Stav::Edge,
        Some(s) if !s.needs_review => Stav::Done,
        _ if rucny == Some(Stav::Work) => Stav::Work,
        _ => Stav::Review,
    }
}
fn na_riadok(r: &Db, songs: &Songs, user: Option<&User>) -> Option<Riadok> {
    let s = r.song_id.and_then(|id| songs.get(&id));
    if user.is_none() && (r.len_clen || s.is_some_and(|s| s.dark)) {
        return None;
    }
    let s = s.filter(|s| vidi(user, s));
    Some(Riadok {
        key: r.key.clone(),
        pozicia: r.pozicia,
        title: r.title.clone(),
        artist: r.artist.clone(),
        trvanie: r.trvanie,
        spotify: r.in_spotify || r.spotify_id.as_ref().is_some_and(|x| !x.is_empty()),
        spotify_id: r.spotify_id.clone(),
        yt: r.yt_id.clone(),
        stav: stav_riadku(r.stav, r.zaklad, s),
        poznamka: r.poznamka.clone().filter(|p| !p.is_empty()),
        clen: r.clen.clone().filter(|_| user.is_some()),
        piesen: s.map(|s| RiadokPiesen { id: s.id, upravi: can_edit(user, s.owner_id), video: yt_id(s.youtube.as_deref()).is_some() }),
    })
}
fn riadky(user: Option<&User>) -> Vec<Riadok> {
    let songs = songy();
    all(&format!("{RIADKY} ORDER BY p.poradie"), [], db_riadok).iter().filter_map(|r| na_riadok(r, &songs, user)).collect()
}
/// One row as the database has it and as this person sees it.
fn riadok(user: &User, key: &str) -> Result<(Db, Riadok), String> {
    jeden(key).and_then(|r| na_riadok(&r, &songy(), Some(user)).map(|x| (r, x))).ok_or("Takú pieseň v zozname nemáme.".into())
}

// ---- the list ----

pub struct Filter {
    pub q: String,
    pub vyskyt: &'static str,
    pub stav: Option<Stav>,
    pub kto: &'static str,
    pub p: Option<String>,
    /// None without one in the address, then the page with the open song, else the first
    pub strana: Option<f64>,
}
const NA_STRANE: usize = 50;

pub fn filter_z(ev: &Ev) -> Filter {
    let vyber = |z: &[&'static str], v: Option<String>| z.iter().copied().find(|x| Some(*x) == v.as_deref()).unwrap_or("vsetky");
    Filter {
        q: js::slice16(js::trim(&ev.q("q").unwrap_or_default()), 0, 200).to_string(),
        vyskyt: vyber(&VYSKYT, ev.q("playlist")),
        stav: ev.q("stav").and_then(|s| Stav::of(&s)),
        kto: if ev.user.is_some() { vyber(&KTO, ev.q("kto")) } else { "vsetky" },
        p: ev.q("p"),
        strana: Some(js::number(&ev.q("strana").unwrap_or_default())).filter(|n| *n != 0.0 && !n.is_nan()).map(|n| n.trunc().max(1.0)),
    }
}

/// Whether a row answers a search: #49 is a position, else every word begins a word of the title, artist or note.
fn sedi_hladanie(q: &str) -> impl Fn(&Riadok) -> bool {
    let cislo = re!(r"^#\s*(\d+)$").find(js::trim(q)).map(|m| js::number(m.get(1)));
    let slova: Vec<String> = zjednodus(q).split(' ').filter(|s| !s.is_empty()).map(|s| format!(" {s}")).collect();
    move |r| match cislo {
        Some(n) => r.pozicia.is_some_and(|p| p as f64 == n),
        None => {
            let text = format!(" {}", zjednodus(&format!("{} {} {}", r.title, r.artist, r.poznamka.as_deref().unwrap_or(""))));
            slova.iter().all(|s| text.contains(s))
        }
    }
}
fn sedi_vyskyt(v: &str, r: &Riadok) -> bool {
    match v {
        "oba" => r.spotify && r.ma_video(),
        "sp" => r.spotify && !r.ma_video(),
        "yt" => !r.spotify && r.ma_video(),
        "v" => r.piesen.is_some(),
        "mimo" => r.piesen.is_none(),
        _ => true,
    }
}

#[derive(Serialize)]
pub struct Celkom {
    spolu: usize,
    #[serde(rename = "vSpevniku")]
    v_spevniku: usize,
    hotove: usize,
}
#[derive(Serialize)]
pub struct Zoznam {
    pub riadky: Vec<Riadok>,
    najdenych: usize,
    #[serde(rename = "vStave")]
    v_stave: usize,
    strana: usize,
    stran: usize,
    pocty: Value,
    celkom: Celkom,
}
pub fn zoznam(user: Option<&User>, f: &Filter) -> Zoznam {
    let mut l = riadky(user);
    let celkom = Celkom { spolu: l.len(), v_spevniku: l.iter().filter(|r| r.piesen.is_some()).count(), hotove: l.iter().filter(|r| r.stav == Stav::Done).count() };
    let sedi = sedi_hladanie(&f.q);
    l.retain(|r| {
        let ci = match f.kto {
            "moje" => r.clen.as_deref() == user.map(|u| u.username.as_str()),
            "volne" => r.volny() && r.stav != Stav::Done,
            _ => true,
        };
        ci && sedi_vyskyt(f.vyskyt, r) && (f.q.is_empty() || sedi(r))
    });
    let v_stave = l.len();
    let mut pocty = [0; STAVY.len()];
    for r in &l {
        pocty[r.stav as usize] += 1;
    }
    l.retain(|r| f.stav.is_none_or(|s| r.stav == s));
    let najdenych = l.len();
    let stran = najdenych.div_ceil(NA_STRANE).max(1);
    let strana = match f.strana {
        Some(n) => n.min(stran as f64) as usize,
        None => l.iter().position(|r| Some(&r.key) == f.p.as_ref()).unwrap_or(0) / NA_STRANE + 1,
    };
    Zoznam {
        riadky: l.into_iter().skip((strana - 1) * NA_STRANE).take(NA_STRANE).collect(),
        najdenych,
        v_stave,
        strana,
        stran,
        pocty: podla_stavu(|s| json!(pocty[s as usize])),
        celkom,
    }
}
/// `{ done: …, review: …, … }`
fn podla_stavu(f: impl Fn(Stav) -> Value) -> Value {
    Value::Object(STAVY.iter().map(|s| (s.1.to_string(), f(s.0))).collect())
}

// ---- one song ----

/// Everything the detail shows about one row, or None when there is no such row for this person.
pub fn detail(user: Option<&User>, key: &str) -> Option<Value> {
    let r = jeden(key)?;
    let songs = songy();
    let riadok = na_riadok(&r, &songs, user)?;
    let zdroj = r.nahravka();
    struct Posluch {
        username: String,
        verdikt: Option<String>,
        zdroj: String,
        zacate: i64,
    }
    let pocuvania = if user.is_some() {
        all("SELECT username, verdikt, zdroj, zacate FROM pocuvania WHERE key = ? ORDER BY kedy", [key], |r| Ok(Posluch { username: r.get(0)?, verdikt: r.get(1)?, zdroj: r.get(2)?, zacate: r.get(3)? }))
    } else {
        vec![]
    };
    let platny = |p: &Posluch| Some(p.zdroj.as_str()) == zdroj;
    let moje = user.and_then(|u| pocuvania.iter().find(|p| p.username == u.username && platny(p)));
    let mut d = js::value(&riadok);
    // songs of the same name the matching was not sure about, for „Je to táto“
    d["menovci"] = user.filter(|_| riadok.piesen.is_none()).map_or(json!([]), |u| menovci(u, &r, &songs));
    d["nesedi"] = json!(zdroj.is_some_and(|z| is("SELECT 1 FROM pocuvania WHERE key = ? AND zdroj = ? AND verdikt = 'ina'", [key, z])));
    d["spornyOd"] = json!(user.and(r.sporny_od.as_ref()));
    d["pocuvania"] = pocuvania.iter().filter_map(|p| p.verdikt.as_ref().map(|v| json!({ "username": p.username, "verdikt": v, "platny": platny(p) }))).collect();
    d["mojVerdikt"] = json!(moje.and_then(|m| m.verdikt.as_ref()));
    // for how many seconds this person has been listening, null when they are not
    d["pocuvam"] = json!(moje.filter(|m| m.verdikt.is_none()).map(|m| (js::now_ms() - m.zacate).div_euclid(1000)));
    d["stavy"] = podla_stavu(|s| json!(zakaz(&riadok, s)));
    d["xpZaPocuvanie"] = json!(user.is_some_and(|u| !ma_xp(&u.username, &POCUVANIE, key) && dnes_pocuvani(&u.username) < POCUVANI_DENNE));
    Some(d)
}
fn menovci(user: &User, r: &Db, songs: &Songs) -> Value {
    let k = kluc_nazvu(&r.title);
    songs.values().filter(|s| vidi(Some(user), s) && kluc_nazvu(&s.title) == k).take(4).map(|s| json!({ "id": s.id, "title": s.title, "artist": s.artist })).collect()
}

/// A row by its key for the pages that add it to the songbook; `skryta`: the songbook has it as someone's private song.
pub fn na_pridanie(user: &User, key: Option<&str>) -> Option<Value> {
    let r = jeden(key.filter(|k| !k.is_empty())?)?;
    let songs = songy();
    let s = r.song_id.and_then(|id| songs.get(&id));
    let vidno = s.filter(|s| vidi(Some(user), s));
    Some(json!({ "key": r.key, "title": r.title, "artist": r.artist, "yt": r.yt_id, "piesen": vidno.map(|s| s.id), "skryta": s.is_some() && vidno.is_none() }))
}

// ---- people ----

struct Clovek {
    username: String,
    meno: String,
    farba: Option<String>,
    xp: i64,
}
fn ludia() -> Vec<Clovek> {
    let events: HashMap<String, i64> = all("SELECT username, sum(body) AS xp FROM xp_events GROUP BY username", [], |r| Ok((r.get(0)?, r.get(1)?))).into_iter().collect();
    db::all("SELECT u.username, u.name, COALESCE(x.add_song + x.edit_song + x.special, 0) AS xp, s.nick_color
        FROM users u LEFT JOIN user_xp x ON x.user_id = u.id LEFT JOIN user_settings s ON s.user_id = u.id", [], |r| {
        let (username, name, xp, color): (String, String, i64, Option<String>) = (r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?);
        let xp = xp + events.get(&username).copied().unwrap_or(0);
        // a colour of its own from level 20 (docs/DESIGN.md)
        let farba = color.filter(|_| level_z(xp) >= LEVEL_FARBY).and_then(|c| match FARBY_PREZYVOK.iter().find(|f| f.0 == c) {
            Some(f) => Some(f.1.to_string()),
            None => Some(c).filter(|c| re!(r"^#[0-9a-f]{6}$", "i").test(c)),
        });
        Ok(Clovek { meno: if name.is_empty() { username.clone() } else { name }, username, farba, xp })
    })
}

/// `new Date(ms).toISOString()`, the time xp_events keeps.
fn iso(ms: i64) -> String {
    let t = ms.rem_euclid(86_400_000);
    format!("{}T{:02}:{:02}:{:02}.{:03}Z", js::show_day(ms.div_euclid(86_400_000)), t / 3_600_000, t / 60_000 % 60, t / 1000 % 60, t % 1000)
}
fn teraz() -> String {
    iso(js::now_ms())
}
/// The day in Bratislava at a moment, since 1970, and when a day starts there.
fn miestny_den(ms: i64) -> i64 {
    (ms + js::offset_ms(ms)).div_euclid(86_400_000)
}
fn zaciatok_dna(den: i64) -> String {
    let ms = den * 86_400_000;
    iso(ms - js::offset_ms(ms))
}
/// Monday 00:00 of this week in Bratislava.
fn zaciatok_tyzdna(ms: i64) -> String {
    let den = miestny_den(ms);
    zaciatok_dna(den - (js::weekday(den) + 6) % 7)
}

/// The band above the list: the week's goal, and for someone signed in their level, the week's five and who can be given a song.
pub fn pas(user: Option<&User>) -> Value {
    let od = zaciatok_tyzdna(js::now_ms());
    let krokov: Option<i64> = one("SELECT count(*) AS n FROM xp_events WHERE kedy >= ?", [&od], |r| r.get(0));
    let tyzden = json!({ "krokov": krokov, "ciel": CIEL_TYZDNA });
    let Some(user) = user else { return json!({ "tyzden": tyzden, "ja": null, "rebricek": [], "clenovia": [] }) };
    let mut l = ludia();
    let xp = l.iter().find(|c| c.username == user.username).map_or(0, |c| c.xp);
    let level = level_z(xp);
    let rebricek: Vec<Value> = all("SELECT username, sum(body) AS xp FROM xp_events WHERE kedy >= ? GROUP BY username ORDER BY xp DESC, min(kedy)", [&od], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))
        .into_iter()
        .filter_map(|(u, xp)| l.iter().find(|c| c.username == u).map(|c| json!({ "username": c.username, "meno": c.meno, "farba": c.farba, "xp": xp })))
        .take(5)
        .collect();
    l.sort_by(|a, b| js::compare(&a.meno, &b.meno));
    json!({
        "tyzden": tyzden,
        "rebricek": rebricek,
        "ja": { "username": user.username, "xp": xp, "level": level, "od": xp_levelu(level), "po": xp_levelu(level + 1), "dnesPocuvani": dnes_pocuvani(&user.username) },
        "clenovia": l.iter().map(|c| json!({ "username": c.username, "meno": c.meno, "farba": c.farba })).collect::<Vec<_>>(),
    })
}

// ---- XP ----

#[derive(Serialize, Clone)]
pub struct Zisk {
    pub body: i64,
    pub popis: String,
}
thread_local! {
    // what a person has just earned, for the message on their next page (kit.rs, lib/zisk.svelte.ts)
    static CERSTVE: RefCell<HashMap<String, Vec<Zisk>>> = RefCell::default();
}
/// XP this person earned since the last answer, and forgets it.
pub fn vyber_zisky(username: &str) -> Vec<Zisk> {
    CERSTVE.with_borrow_mut(|c| c.remove(username)).unwrap_or_default()
}

fn ma_xp(username: &str, xp: &Xp, ciel: &str) -> bool {
    is("SELECT 1 FROM xp_events WHERE username = ? AND typ = ? AND ciel = ?", [username, xp.typ, ciel])
}
/// Whether anybody has XP for this.
fn ma_niekto(xp: &Xp, ciel: &str) -> bool {
    is("SELECT 1 FROM xp_events WHERE typ = ? AND ciel = ?", [xp.typ, ciel])
}
/// Gives XP once for a person, action and target.
fn odmen(user: &User, xp: &Xp, ciel: &str) {
    if run("INSERT OR IGNORE INTO xp_events (username, typ, ciel, body, kedy) VALUES (?, ?, ?, ?, ?)", params![user.username, xp.typ, ciel, xp.body, teraz()]) > 0 {
        CERSTVE.with_borrow_mut(|c| c.entry(user.username.clone()).or_default().push(Zisk { body: xp.body, popis: xp.popis.into() }));
    }
}
/// Gives XP only to the first person ever.
fn odmen_prveho(user: &User, xp: &Xp, ciel: &str) {
    if !ma_niekto(xp, ciel) {
        odmen(user, xp, ciel);
    }
}
fn dnes_pocuvani(username: &str) -> i64 {
    let od = zaciatok_dna(miestny_den(js::now_ms()));
    one("SELECT count(*) FROM xp_events WHERE username = ? AND typ = ? AND kedy >= ?", [username, POCUVANIE.typ, &od], |r| r.get(0)).unwrap_or(0)
}

fn kluce_piesne(id: i64) -> Vec<String> {
    all("SELECT p.key FROM polozky p LEFT JOIN rucne r ON r.key = p.key
        WHERE p.aktivna = 1 AND (r.song_id = ? OR (r.song_id IS NULL AND p.song_id = ?)) ORDER BY p.poradie", [id, id], |r| r.get(0))
}
/// The work on a row is over once its song is in the songbook: the plan and „Rozpracované“ go, who did it stays.
fn zrus_plan(key: &str) {
    run("UPDATE rucne SET stav = NULL WHERE key = ? AND stav IN ('plan', 'work', 'none')", [key]);
}
fn odmen_zaradenie(user: &User, id: i64) {
    let keys = kluce_piesne(id);
    // one song is one step, also when the playlist has it three times or another row was tied to it by hand
    if let Some(key) = keys.first().filter(|_| !keys.iter().any(|k| ma_niekto(&ZARADENIE, k))) {
        odmen(user, &ZARADENIE, key);
    }
}

/// After a song was saved (edit.rs): ties a new one to its row, and gives XP for the new song or for one checked with its
/// recording. The song is saved already, so whatever goes wrong here only goes to the log.
pub fn piesen_ulozena(user: &User, id: i64, nova: bool, overena: bool) {
    let done = catch_unwind(AssertUnwindSafe(|| naraz(|| {
        if nova {
            sparuj_znova();
            kluce_piesne(id).iter().for_each(|k| zrus_plan(k));
            odmen_zaradenie(user, id);
        }
        if overena {
            let keys = kluce_piesne(id);
            keys.iter().for_each(|k| zrus_plan(k));
            let video = songy().get(&id).is_some_and(|s| yt_id(s.youtube.as_deref()).is_some());
            if video || keys.iter().any(|k| jeden(k).is_some_and(|r| r.nahravka().is_some())) {
                odmen(user, &OVERENIE, &format!("piesen:{id}"));
            }
        }
    })));
    if done.is_err() {
        eprintln!("zoznam: pieseň {id} je uložená, ale zoznam o nej nevie");
    }
}

/// Ties a row to the song that was added from it. XP only for a song that is new (`nova`), not for one found there.
pub fn zarad_piesen(user: &User, key: &str, id: i64, nova: bool) {
    let Some(r) = jeden(key) else { return };
    if !songy().get(&id).is_some_and(|s| vidi(Some(user), s)) {
        return;
    }
    naraz(|| {
        if r.song_id != Some(id) {
            uprav(user, key, vec![("song_id", id.into())]);
        }
        zrus_plan(key);
        if nova {
            odmen_zaradenie(user, id);
        }
    });
}

// ---- changes ----

/// Writes these columns of `rucne`.
fn uprav(user: &User, key: &str, co: Vec<(&str, Sql)>) {
    run("INSERT OR IGNORE INTO rucne (key) VALUES (?)", [key]);
    let polia: String = co.iter().map(|p| format!("{} = ?, ", p.0)).collect();
    let args = co.into_iter().map(|p| p.1).chain([user.username.clone().into(), teraz().into(), key.to_string().into()]);
    run(&format!("UPDATE rucne SET {polia}kto = ?, kedy = ? WHERE key = ?"), params_from_iter(args));
}
fn sql_text(s: &str) -> Sql {
    s.to_string().into()
}
fn sql_stav(s: Stav) -> Sql {
    sql_text(s.id())
}

/// A change, or in words for the person why it was not made.
pub type Zmena = Result<(), String>;

/// Why a person may not give a row this state, None when they may.
fn zakaz(r: &Riadok, stav: Stav) -> Option<&'static str> {
    match (stav, &r.piesen) {
        (Stav::Done | Stav::Review, None) => Some("Najprv pridaj pieseň do spevníka."),
        (Stav::Done | Stav::Review, Some(p)) if !p.upravi => Some("Zmení to správca alebo ten, kto pieseň pridal."),
        (Stav::Plan | Stav::None, Some(_)) => Some("Pieseň už v spevníku je."),
        (Stav::Work, Some(_)) if r.stav == Stav::Done => Some(HOTOVA),
        _ => None,
    }
}
const HOTOVA: &str = "Pieseň je už hotová, najprv ju vráť na kontrolu.";

/// Changes a row's state; Hotové and Na kontrolu mark the song itself.
pub fn zmen_stav(user: &User, key: &str, stav: Stav) -> Zmena {
    let (r, riadok) = riadok(user, key)?;
    if riadok.stav == stav {
        return Ok(());
    }
    let piesen = riadok.piesen.as_ref().map(|p| p.id);
    let song_stav = piesen.map(|id| if songy()[&id].needs_review { Stav::Review } else { Stav::Done });
    // back to the state the song has anyway changes nothing in the songbook, so anyone may
    if let Some(preco) = zakaz(&riadok, stav).filter(|_| Some(stav) != song_stav) {
        return Err(format!("{} sa nedá nastaviť. {preco}", stav.meno()));
    }
    if stav == Stav::Work && song_stav == Some(Stav::Done) {
        return Err(format!("Rozpracované sa nedá nastaviť. {HOTOVA}"));
    }
    let vyriesil = riadok.stav == Stav::Edge && r.sporny_od.as_ref() != Some(&user.username);
    let piesne = matches!(stav, Stav::Done | Stav::Review);
    naraz(|| {
        let mut co = vec![("stav", if piesne { Sql::Null } else { sql_stav(stav) }), ("sporny_od", if stav == Stav::Edge { sql_text(&user.username) } else { Sql::Null })];
        if stav == Stav::Work && riadok.volny() {
            co.push(("clen", sql_text(&user.username)));
        } else if stav == Stav::None {
            co.push(("clen", Sql::Null));
        }
        uprav(user, key, co);
        if vyriesil {
            odmen_prveho(user, &SPORNY, key);
        }
    });
    if let Some(id) = piesen.filter(|_| piesne && Some(stav) != song_stav) {
        set_checked(user, id, stav == Stav::Done);
    }
    Ok(())
}

/// Gives a row to a person, or to nobody (""). Someone who has a song is working on it.
pub fn prirad_clena(user: &User, key: &str, username: &str) -> Zmena {
    let (r, riadok) = riadok(user, key)?;
    if !username.is_empty() {
        if db::one("SELECT 1 FROM users WHERE username = ?", [username], |_| Ok(())).is_none() {
            return Err("Takého člena nemáme.".into());
        }
        if riadok.stav == Stav::Done {
            return Err("Pieseň je už hotová, netreba ju nikomu dávať.".into());
        }
    }
    let mut co = vec![("clen", if username.is_empty() { Sql::Null } else { sql_text(username) })];
    if !username.is_empty() {
        if riadok.piesen.is_none() && matches!(riadok.stav, Stav::Plan | Stav::None) {
            co.push(("stav", sql_stav(Stav::Work)));
        }
    } else if r.stav == Some(Stav::Work) {
        co.push(("stav", if riadok.piesen.is_some() { Sql::Null } else { sql_stav(Stav::Plan) }));
    }
    uprav(user, key, co);
    Ok(())
}

pub fn zmen_poznamku(user: &User, key: &str, text: &str) -> Zmena {
    riadok(user, key)?;
    let t = js::one_line(text);
    if js::len16(&t) > 300 {
        return Err("Poznámka môže mať najviac 300 znakov.".into());
    }
    uprav(user, key, vec![("poznamka", t.into())]);
    Ok(())
}

/// Adds a missing YouTube or Spotify link, or a better one for a recording that is another version.
pub fn dopln_odkaz(user: &User, key: &str, odkaz: &str) -> Zmena {
    let (r, _) = riadok(user, key)?;
    let (pole, co, nove, stare) = if let Some(yt) = yt_id(Some(odkaz)) {
        ("yt_id", "yt", yt, r.yt_id)
    } else if let Some(sp) = spotify_id(odkaz) {
        ("spotify_id", "sp", sp, r.spotify_id)
    } else {
        return Err("Vlož odkaz na video z YouTube alebo na skladbu na Spotify.".into());
    };
    if stare.as_ref() == Some(&nove) {
        return Err("Tento odkaz tu už je.".into());
    }
    if let Some((title, pozicia)) = one(&format!("SELECT p.title, p.pozicia FROM polozky p LEFT JOIN rucne r ON r.key = p.key
        WHERE p.aktivna = 1 AND p.key != ? AND COALESCE(r.{pole}, p.{pole}) = ?"), [key, &nove], |r| Ok((r.get::<_, String>(0)?, r.get::<_, Option<i64>>(1)?))) {
        return Err(format!("Tento odkaz už má {title}{}.", pozicia.filter(|p| *p != 0).map_or(String::new(), |p| format!(" (#{p})"))));
    }
    let zisk = match stare.filter(|s| !s.is_empty()) {
        None => true,
        Some(s) => is("SELECT 1 FROM pocuvania WHERE key = ? AND zdroj = ? AND verdikt = 'ina' AND username != ?", [key, &s, &user.username]),
    };
    naraz(|| {
        uprav(user, key, vec![(pole, nove.into())]);
        if zisk {
            odmen_prveho(user, &ODKAZ, &format!("{key}#{co}"));
        }
        if r.song_id.is_none() && pole == "yt_id" {
            sparuj_znova();
        }
    });
    Ok(())
}

/// Ties a row to the song of the songbook that is the same one, or with 0 unties a wrong one. No XP: nothing was added.
pub fn spoj(user: &User, key: &str, id: i64) -> Zmena {
    riadok(user, key)?;
    if id != 0 && !songy().get(&id).is_some_and(|s| vidi(Some(user), s)) {
        return Err("Takú pieseň v spevníku nemáme.".into());
    }
    naraz(|| {
        uprav(user, key, vec![("song_id", id.into())]);
        if id != 0 {
            zrus_plan(key);
        }
    });
    Ok(())
}

/// Starts listening to a row's recording; the verdict counts POCUVAT_SEKUND later.
pub fn zacni_pocuvat(user: &User, key: &str) -> Zmena {
    let (r, _) = riadok(user, key)?;
    let zdroj = r.nahravka().ok_or("Pieseň nemá odkaz na nahrávku. Doplň ho a potom ju vypočuj.")?;
    // opening it again does not start the wait anew
    run("INSERT INTO pocuvania (key, username, zdroj, zacate) VALUES (?, ?, ?, ?)
        ON CONFLICT(key, username) DO UPDATE SET zdroj = excluded.zdroj, zacate = excluded.zacate, verdikt = NULL, kedy = NULL
        WHERE zdroj != excluded.zdroj OR verdikt IS NOT NULL", params![key, user.username, zdroj, js::now_ms()]);
    Ok(())
}

pub fn daj_verdikt(user: &User, key: &str, verdikt: &str) -> Zmena {
    let (r, _) = riadok(user, key)?;
    if !matches!(verdikt, "sedi" | "ina" | "sporny") {
        return Err("Vyber, či nahrávka sedí.".into());
    }
    let zacate: Option<i64> = one("SELECT zacate FROM pocuvania WHERE key = ? AND username = ? AND zdroj = ? AND verdikt IS NULL", params![key, user.username, r.nahravka()], |r| r.get(0));
    let zacate = zacate.ok_or("Najprv si nahrávku pusti.")?;
    let cakat = (POCUVAT_SEKUND - (js::now_ms() - zacate) as f64 / 1000.0).ceil();
    if cakat > 0.0 {
        return Err(format!("Počúvaj ešte {cakat} s, potom daj verdikt."));
    }
    naraz(|| {
        run("UPDATE pocuvania SET verdikt = ?, kedy = ? WHERE key = ? AND username = ?", [verdikt, &teraz(), key, &user.username]);
        if verdikt == "sporny" {
            uprav(user, key, vec![("stav", sql_stav(Stav::Edge)), ("sporny_od", sql_text(&user.username))]);
        }
        if dnes_pocuvani(&user.username) < POCUVANI_DENNE {
            odmen(user, &POCUVANIE, key);
        }
    });
    Ok(())
}

// ---- what to do next ----

/// The first song waiting for a check that this person may finish with its video.
pub fn dalsia_na_overenie(user: &User) -> Option<i64> {
    let songs = songy();
    riadky(Some(user)).iter().filter(|r| r.stav == Stav::Review && (r.volny() || r.clen.as_ref() == Some(&user.username)))
        .filter_map(|r| r.piesen.as_ref())
        .find(|p| p.upravi && p.video && songs[&p.id].public && !ma_xp(&user.username, &OVERENIE, &format!("piesen:{}", p.id)))
        .map(|p| p.id)
}

/// A random row nobody has listened to yet, with a video that plays right in the page.
pub fn nahodna_na_pocuvanie(user: &User) -> Option<String> {
    let pocute: HashSet<String> = all("SELECT key FROM pocuvania WHERE verdikt IS NOT NULL", [], |r| r.get(0)).into_iter().collect();
    let mut mozne: Vec<Riadok> = riadky(Some(user)).into_iter().filter(|r| r.ma_video() && r.stav != Stav::Done && !pocute.contains(&r.key)).collect();
    if mozne.is_empty() {
        return None;
    }
    let i = (js::chance() * mozne.len() as f64) as usize;
    Some(mozne.swap_remove(i).key)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_week_starts_on_monday_at_midnight_in_bratislava() {
        let den = |s: &str, h: i64, m: i64| js::parse_day(s).unwrap() * 86_400_000 + h * 3_600_000 + m * 60_000;
        assert_eq!(zaciatok_tyzdna(den("2026-12-22", 10, 0)), "2026-12-20T23:00:00.000Z");
        assert_eq!(zaciatok_tyzdna(den("2026-12-20", 22, 30)), "2026-12-13T23:00:00.000Z");
        assert_eq!(zaciatok_tyzdna(den("2026-07-01", 10, 0)), "2026-06-28T22:00:00.000Z");
        // the hour changed on Sunday 29 March: that day started before it, the week after it
        assert_eq!(zaciatok_dna(miestny_den(den("2026-03-29", 12, 0))), "2026-03-28T23:00:00.000Z");
        assert_eq!(zaciatok_tyzdna(den("2026-03-31", 12, 0)), "2026-03-29T22:00:00.000Z");
    }
}

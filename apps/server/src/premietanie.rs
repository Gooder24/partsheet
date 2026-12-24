//! Port of lib/server/premietanie.ts: the screens (plátna) that show songs, the slides they show, and the pictures
//! given to them. Node keeps the screens in platna.json, the hand-made slides in song-slides.json and the pictures in
//! pozadia/ next to the database.
use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::Write;
use std::path::PathBuf;
use std::pin::Pin;
use std::rc::Rc;
use std::sync::OnceLock;
use std::task::{Context, Poll};
use std::time::Duration;

use bytes::Bytes;
use futures_util::Stream;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use tokio::sync::mpsc::{self, UnboundedReceiver, UnboundedSender};
use tokio::time::{Instant, Interval, interval_at};

use crate::auth::User;
use crate::db;
use crate::js;
use crate::program_store::programy;
use crate::re;
use crate::shared::engine::transpose_content;
use crate::shared::key::{key_of, steps_to};
use crate::shared::premietanie::{Kopia, Look, MiestoRef, Pos, ProgSong, Stav, Zariadenie, at as item_at, kde, kopia};
use crate::shared::program::den::datum;
use crate::shared::program::modlitby::{Modlitba, modlitba};
use crate::shared::slides::{Step, break_line, draft_slides, parse_slides, steps_of, text_steps};
use crate::songbook_keys::songbook_keys;
use crate::spolocenstva::{miesto, miesto_platna, nastav_platno, spevniky_miesta, spevniky_platna};
use crate::subor::{Subor, dnes, now};

const SCREENS: Subor = Subor { name: "platna.json", empty: "[]" };
const SLIDES: Subor = Subor { name: "song-slides.json", empty: "{}" };

// without 0, O, 1, I and L: the code is read off a screen across a church and typed into a tablet
const ALPHABET: &[u8] = b"ABCDEFGHJKMNPQRSTUVWXYZ23456789";
// a screen nobody took over is forgotten after a day, and there are never more than this many waiting
const UNCLAIMED_FOR: i64 = 24 * 60 * 60 * 1000;
const MAX_UNCLAIMED: usize = 300;
const MAX_QUEUE: usize = 200;
// A program of a Mass or of worship also holds hymns of the JKS and prayers: in the queue, where a song is its id, a
// hymn is its number with a minus and a prayer -(10000 + its number), so a queue stays a list of numbers.
const MODLITBA: i64 = 10_000;
const PRAYER_KEYS: [&str; 10] = ["duch", "fatima", "dusa", "zvelebeny", "magnifikat", "anjel", "raduj", "otcenas", "ochrana", "zdravas_kralovna"];
const BACKGROUNDS: [&str; 4] = ["cierna", "obrazok", "video", "kamera"];
const MAX_BACKGROUND: f64 = 200.0 * 1024.0 * 1024.0;
const NOT_WAITING: &str = "Plátno s takým kódom teraz nečaká. Pozri, či je stránka /platno na obrazovke otvorená, a opíš kód z nej.";
pub const NO_SCREEN_CODE: &str = "Také plátno nie je.";
pub const SIGN_IN: &str = "Na toto sa treba prihlásiť.";

// ---- the state ----

#[derive(Clone, Serialize, Deserialize)]
struct Screen {
    code: String,
    name: String,
    owner: Option<i64>,
    created: String,
    from: Option<String>,
    queue: Vec<i64>,
    pos: Pos,
    blank: bool,
    look: Look,
    rev: i64,
    prog: i64,
    #[serde(default)]
    zariadenie: Option<Zariadenie>,
    #[serde(default)]
    kniha: Option<i64>,
}

#[derive(Clone, Copy, PartialEq)]
enum Role {
    Platno,
    Ovladac,
}
/// A page or a controller that watches a screen.
struct Sub {
    id: u64,
    code: String,
    role: Role,
    tx: UnboundedSender<String>,
}
#[derive(Default)]
struct State {
    /// in the order they were made, as the Node map keeps them
    screens: Vec<Screen>,
    /// code and when it was made, for the screens nobody took over yet
    waiting: Vec<(String, i64)>,
    subs: Vec<Sub>,
    next_sub: u64,
}

thread_local! {
    static STATE: RefCell<Option<State>> = const { RefCell::new(None) };
}

fn with<T>(f: impl FnOnce(&mut State) -> T) -> T {
    STATE.with_borrow_mut(|st| f(st.get_or_insert_with(load)))
}
fn load() -> State {
    let screens = serde_json::from_value(SCREENS.read()).expect("platna.json");
    State { screens, ..State::default() }
}

fn persist(screens: &[Screen]) {
    let owned: Vec<&Screen> = screens.iter().filter(|s| s.owner.is_some()).collect();
    SCREENS.write(&js::value(&owned));
}
fn position(st: &State, code: &str) -> Option<usize> {
    st.screens.iter().position(|s| s.code == code)
}
fn outputs(subs: &[Sub], code: &str) -> usize {
    subs.iter().filter(|x| x.code == code && x.role == Role::Platno).count()
}
fn stav_of(subs: &[Sub], s: &Screen) -> Stav {
    Stav {
        name: s.name.clone(),
        miesto: miesto_platna(&s.code).map(|m| MiestoRef { id: m.id, meno: m.meno }),
        zariadenie: s.zariadenie.clone(),
        kniha: s.kniha,
        claimed: s.owner.is_some(),
        rev: s.rev,
        prog: s.prog,
        from: s.from.clone(),
        queue: s.queue.clone(),
        pos: s.pos,
        blank: s.blank,
        look: s.look.clone(),
        outputs: outputs(subs, &s.code),
        presun: None,
    }
}
/// Sends what a screen shows now to everyone watching it.
fn tell(subs: &[Sub], code: &str, stav: &Stav) {
    let json = js::stringify(stav);
    for sub in subs.iter().filter(|x| x.code == code) {
        let _ = sub.tx.send(json.clone());
    }
}
/// A change of a screen: everyone watching hears it, and a screen someone owns is written down.
fn changed(st: &mut State, code: &str, program: bool) {
    let Some(i) = position(st, code) else { return };
    let s = &mut st.screens[i];
    s.rev += 1;
    if program {
        s.prog += 1;
    }
    if s.owner.is_some() {
        persist(&st.screens);
    }
    let stav = stav_of(&st.subs, &st.screens[i]);
    tell(&st.subs, code, &stav);
}

/// A new screen that shows its code and waits for someone to take it over.
fn new_screen_in(st: &mut State) -> String {
    let old = js::now_ms() - UNCLAIMED_FOR;
    let mut i = 0;
    while i < st.waiting.len() {
        if st.waiting[i].1 < old || st.waiting.len() > MAX_UNCLAIMED {
            let (code, _) = st.waiting.remove(i);
            if let Some(j) = position(st, &code) {
                if st.screens[j].owner.is_none() {
                    st.screens.remove(j);
                }
            }
        } else {
            i += 1;
        }
    }
    let code = loop {
        let bytes: [u8; 6] = js::random();
        let code: String = bytes.iter().map(|&b| ALPHABET[b as usize % ALPHABET.len()] as char).collect();
        if position(st, &code).is_none() {
            break code;
        }
    };
    st.screens.push(Screen {
        code: code.clone(),
        name: String::new(),
        owner: None,
        created: now(),
        from: None,
        queue: vec![],
        pos: Pos { song: -1, step: -1 },
        blank: false,
        look: Look::default(),
        rev: 0,
        prog: 0,
        zariadenie: None,
        kniha: None,
    });
    st.waiting.push((code.clone(), js::now_ms()));
    code
}
pub fn new_screen() -> String {
    with(new_screen_in)
}

/// The code as a screen shows it, or None when it cannot be one.
pub fn clean_code(raw: &str) -> Option<String> {
    let code: String = raw.to_uppercase().chars().filter(|c| c.is_ascii_uppercase() || c.is_ascii_digit()).collect();
    let ok = code.len() == 6 && code.bytes().all(|b| b.is_ascii_uppercase() || (b'2'..=b'9').contains(&b));
    ok.then_some(code)
}

pub fn screen_stav(code: &str) -> Option<Stav> {
    with(|st| position(st, code).map(|i| stav_of(&st.subs, &st.screens[i])))
}

/// The screens someone runs: their own, for an admin everyone's; the ones of places are listed by their place.
pub fn screens_of(user: &User) -> Vec<Value> {
    with(|st| {
        let place: HashSet<String> = st.screens.iter().filter(|s| miesto_platna(&s.code).is_some()).map(|s| s.code.clone()).collect();
        let mut list: Vec<(String, Value)> = vec![];
        for s in st.screens.iter().filter(|s| s.owner.is_some() && !place.contains(&s.code) && (user.admin || s.owner == Some(user.id))) {
            let v = js::object([
                ("code", js::value(&s.code)),
                ("name", js::value(&s.name)),
                ("songs", js::value(s.queue.len())),
                ("from", js::value(&s.from)),
                ("outputs", js::value(outputs(&st.subs, &s.code))),
                ("mine", js::value(s.owner == Some(user.id))),
            ]);
            list.push((s.name.clone(), v));
        }
        list.sort_by(|a, b| js::compare(&a.0, &b.0));
        list.into_iter().map(|x| x.1).collect()
    })
}

/// Takes over the screen that shows this code. Whoever is signed in and has the code runs it afterwards.
pub fn claim(code: &str, user: &User, name: &str) -> Option<String> {
    with(|st| {
        let Some(i) = position(st, code) else { return Some(NOT_WAITING.to_string()) };
        let one = js::one_line(name);
        let title = js::slice16(&one, 0, 60);
        if st.screens[i].owner.is_none() {
            st.screens[i].owner = Some(user.id);
            st.screens[i].name = if title.is_empty() { "Plátno".into() } else { title.into() };
            st.waiting.retain(|w| w.0 != code);
        } else if !title.is_empty() && (user.admin || st.screens[i].owner == Some(user.id)) {
            st.screens[i].name = title.into();
        }
        changed(st, code, false);
        None
    })
}

/// The plátno of a place, made the first time someone needs it. It stays with the place whichever device projects.
pub fn platno_miesta(miesto_id: i64, user: &User) -> Option<String> {
    let m = miesto(miesto_id)?;
    if let Some(k) = &m.platno {
        if with(|st| position(st, k).is_some()) {
            return Some(k.clone());
        }
    }
    let (code, prvy) = with(|st| {
        let code = new_screen_in(st);
        let i = position(st, &code).expect("the screen made now");
        st.screens[i].owner = Some(user.id);
        st.screens[i].name = m.meno.clone();
        st.waiting.retain(|w| w.0 != code);
        nastav_platno(miesto_id, &code);
        // the nearest programme or the newest songbook of the place is there from the start, else one its people carry along
        let tu: HashSet<i64> = spevniky_miesta(miesto_id).as_array().map(|a| a.iter().filter_map(|b| b["id"].as_i64()).collect()).unwrap_or_default();
        let smie = spevniky_platna(miesto_id);
        let knihy = songbooks_to_load();
        let prvy = knihy.iter().find(|b| tu.contains(&b.id)).or_else(|| knihy.iter().find(|b| smie.contains(&b.id))).map(|b| b.id);
        changed(st, &code, false);
        (code, prvy)
    });
    if let Some(id) = prvy {
        spevnik_zmeneny(id);
    }
    Some(code)
}

/// What the place's page says about its projector.
pub fn premietac_miesta(miesto_id: i64) -> Option<Value> {
    let k = miesto(miesto_id)?.platno.filter(|k| !k.is_empty())?;
    with(|st| {
        let s = &st.screens[position(st, &k)?];
        Some(js::object([
            ("kod", js::value(&s.code)),
            ("zariadenie", js::value(&s.zariadenie)),
            ("outputs", js::value(outputs(&st.subs, &s.code))),
            ("from", js::value(&s.from)),
            ("piesni", js::value(s.queue.len())),
        ]))
    })
}

/// A screen that shows a code (/platno) becomes the projector of a place: its page goes over to the place's plátno.
pub fn daj_miestu(code: &str, miesto_id: i64, user: &User) -> Option<String> {
    const WAITING: &str = "Obrazovka s takým kódom teraz nečaká. Pozri, či je na nej otvorená stránka /platno, a opíš kód z nej.";
    let waiting = with(|st| position(st, code).is_some_and(|i| st.screens[i].owner.is_none()));
    let to = if waiting { platno_miesta(miesto_id, user) } else { None };
    let Some(to) = to else { return Some(WAITING.into()) };
    with(|st| {
        let Some(i) = position(st, code) else { return };
        let mut stav = stav_of(&st.subs, &st.screens[i]);
        stav.presun = Some(to.clone());
        stav.rev = st.screens[i].rev + 1;
        tell(&st.subs, code, &stav);
        st.screens.remove(i);
        st.waiting.retain(|w| w.0 != code);
        st.subs.retain(|x| x.code != code);
    });
    None
}

/// The place has another name, or is no more: its plátno follows.
pub fn miesto_zmenene(code: Option<&str>, meno: Option<&str>) {
    let Some(code) = code else { return };
    with(|st| {
        if position(st, code).is_none() {
            return;
        }
        match meno.filter(|m| !m.is_empty()) {
            Some(meno) => {
                let i = position(st, code).expect("checked above");
                st.screens[i].name = meno.to_string();
                changed(st, code, false);
            }
            None => forget(st, code),
        }
    });
}

/// Whether this user may let the screen go: whoever took it over, or an admin.
pub fn owns_screen(code: &str, user: &User) -> bool {
    with(|st| position(st, code).is_some_and(|i| user.admin || st.screens[i].owner == Some(user.id)))
}

/// Lets a screen go: it shows a new code again and its program is forgotten.
pub fn remove_screen(code: &str, user: &User) -> bool {
    let exists = with(|st| position(st, code).is_some());
    // the plátno of a place goes only with the place
    if !exists || miesto_platna(code).is_some() || !owns_screen(code, user) {
        return false;
    }
    with(|st| forget(st, code));
    true
}
/// Takes a screen away: its pages hear that it is gone.
fn forget(st: &mut State, code: &str) {
    let Some(i) = position(st, code) else { return };
    let s = st.screens.remove(i);
    persist(&st.screens);
    drop_backgrounds(code, "");
    let mut stav = stav_of(&st.subs, &s);
    stav.claimed = false;
    stav.name = String::new();
    stav.rev = s.rev + 1;
    tell(&st.subs, code, &stav);
    st.subs.retain(|x| x.code != code);
}

/// A page or a controller that watches a screen. Dropping it stops the watching and its keep-alive.
pub struct Watch {
    code: String,
    id: u64,
    role: Role,
    rx: UnboundedReceiver<String>,
    beat: Interval,
}
/// Watches a screen: what it shows now and every change. None when there is no such screen.
pub fn watch(code: &str, ovladac: bool) -> Option<Watch> {
    let role = if ovladac { Role::Ovladac } else { Role::Platno };
    let (tx, rx) = mpsc::unbounded_channel();
    let id = with(|st| {
        let i = position(st, code)?;
        st.next_sub += 1;
        let id = st.next_sub;
        st.subs.push(Sub { id, code: code.into(), role, tx });
        let stav = stav_of(&st.subs, &st.screens[i]);
        if role == Role::Platno {
            // a screen that came or went changes the number the controller shows
            tell(&st.subs, code, &stav);
        } else if let Some(sub) = st.subs.last() {
            let _ = sub.tx.send(js::stringify(&stav));
        }
        Some(id)
    })?;
    let every = Duration::from_secs(20);
    Some(Watch { code: code.into(), id, role, rx, beat: interval_at(Instant::now() + every, every) })
}

impl Stream for Watch {
    type Item = Bytes;
    fn poll_next(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Option<Bytes>> {
        if let Poll::Ready(Some(json)) = self.rx.poll_recv(cx) {
            return Poll::Ready(Some(Bytes::from(format!("event: stav\ndata: {json}\n\n"))));
        }
        // a proxy drops a stream that says nothing; a comment line keeps it open
        if self.beat.poll_tick(cx).is_ready() {
            return Poll::Ready(Some(Bytes::from_static(b": tu\n\n")));
        }
        Poll::Pending
    }
}
impl Drop for Watch {
    fn drop(&mut self) {
        // the thread may be ending: then there is nothing left to tell
        let _ = STATE.try_with(|cell| {
            let Ok(mut guard) = cell.try_borrow_mut() else { return };
            let Some(st) = guard.as_mut() else { return };
            st.subs.retain(|x| x.id != self.id);
            if self.role == Role::Platno {
                if let Some(i) = position(st, &self.code) {
                    let stav = stav_of(&st.subs, &st.screens[i]);
                    tell(&st.subs, &self.code, &stav);
                }
            }
        });
    }
}

// ---- the program ----

fn hymns() -> &'static HashMap<i64, String> {
    static HYMNS: OnceLock<HashMap<i64, String>> = OnceLock::new();
    HYMNS.get_or_init(|| {
        #[derive(Deserialize)]
        struct Jks {
            n: i64,
            t: String,
        }
        let list: Vec<Jks> = serde_json::from_str(include_str!("../../web/src/lib/program/jks.json")).expect("jks.json");
        list.into_iter().map(|j| (-j.n, j.t)).collect()
    })
}
fn prayer(id: i64) -> Option<&'static Modlitba> {
    PRAYER_KEYS.iter().filter_map(|k| modlitba(k)).find(|m| -(MODLITBA + m.cislo) == id)
}
fn unsung(id: i64) -> Option<ProgSong> {
    if let Some(hymn) = hymns().get(&id).filter(|h| !h.is_empty()) {
        // the words of a hymn are in the book people hold, the screen says which one to open
        let number = format!("JKS {}", -id);
        let mut lines = vec![number.clone()];
        lines.extend(break_line(hymn));
        let steps = vec![Step { label: "JKS".into(), note: String::new(), lines, part: 1, of: 1 }];
        return Some(ProgSong { id, title: hymn.clone(), artist: Some(number), steps, drafted: false, problems: vec![], unsung: true });
    }
    prayer(id).map(|m| ProgSong {
        id,
        title: m.t.into(),
        artist: Some("modlitba".into()),
        steps: text_steps("Modlitba", m.text),
        drafted: false,
        problems: vec![],
        unsung: true,
    })
}

/// The songs of a queue with their slides, as the screen's owner sees them (their private songs too).
fn songs_of(queue: &[i64], owner: Option<i64>) -> Vec<ProgSong> {
    if queue.is_empty() {
        return vec![];
    }
    // the owner's row: is_admin, and the id that owns private songs
    let owner = owner.and_then(|id| db::one("SELECT id, is_admin FROM users WHERE id = ?", params![id], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?))));
    let rows: HashMap<i64, SongRow> = db::all(&format!("SELECT id, title, artist, content, public, owner_id FROM songs WHERE id IN ({})", db::list(queue)), params![], |r| {
        Ok(SongRow { id: r.get(0)?, title: r.get(1)?, artist: r.get(2)?, content: r.get(3)?, public: r.get::<_, i64>(4)? != 0, owner_id: r.get(5)? })
    })
    .into_iter()
    .map(|r| (r.id, r))
    .collect();
    let saved = SLIDES.read();
    queue
        .iter()
        .map(|&id| {
            if id < 0 {
                if let Some(other) = unsung(id) {
                    return other;
                }
            }
            let visible = rows.get(&id).filter(|r| r.public || owner.is_some_and(|o| o.1 != 0) || owner.is_some_and(|o| r.owner_id == Some(o.0)));
            let Some(r) = visible else {
                // a song that is gone, or private to someone else, keeps its place so the others do not move under the operator
                return ProgSong { id, title: "Pieseň už nie je v spevníku".into(), artist: None, steps: vec![], drafted: false, problems: vec![], unsung: false };
            };
            let entry = saved.get(id.to_string()).filter(|e| !e.is_null());
            let text = entry.and_then(|e| e.get("text")).and_then(Value::as_str).map_or_else(|| draft_slides(&r.content), str::to_string);
            let parsed = parse_slides(&text);
            ProgSong { id, title: r.title.clone(), artist: r.artist.clone(), steps: steps_of(&parsed), drafted: entry.is_none(), problems: parsed.problems, unsung: false }
        })
        .collect()
}
struct SongRow {
    id: i64,
    title: String,
    artist: Option<String>,
    content: String,
    public: bool,
    owner_id: Option<i64>,
}

fn exists(ids: &[i64]) -> HashSet<i64> {
    let mut known: HashSet<i64> = ids.iter().copied().filter(|&id| hymns().contains_key(&id) || prayer(id).is_some()).collect();
    if !ids.is_empty() {
        known.extend(db::all(&format!("SELECT id FROM songs WHERE id IN ({})", db::list(ids)), params![], |r| r.get::<_, i64>(0)));
    }
    known
}

/// The songs of a public songbook in the order they are projected in; None when there is no such songbook.
fn poradie(id: i64) -> Option<(String, Vec<i64>)> {
    let (name, songs) = db::one("SELECT name, songs FROM songbooks WHERE id = ? AND public = 1", params![id], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?;
    let ids: Vec<i64> = match programy().get(&id) {
        Some(p) => p
            .polozky
            .iter()
            .flat_map(|x| match (x.druh.as_str(), x.modlitba.as_deref()) {
                ("modlitba", Some(key)) => {
                    // a prayer of an unknown key is a broken program: the page answers with a failure
                    let cislo = modlitba(key).expect("a prayer of the program").cislo;
                    vec![-(MODLITBA + cislo)]
                }
                _ => x.id.filter(|&i| i != 0).into_iter().collect(),
            })
            .collect(),
        None => {
            let mut ids: Vec<i64> = vec![];
            for x in re!(r"[,;\s]+").split(&songs) {
                if let Some(m) = re!(r"^\d+-(\d+)$").find(x) {
                    let n = m.get(1).parse::<i64>().unwrap_or(0);
                    if !ids.contains(&n) {
                        ids.push(n);
                    }
                }
            }
            ids
        }
    };
    let known = exists(&ids);
    Some((name, ids.into_iter().filter(|x| known.contains(x)).take(MAX_QUEUE).collect()))
}

/// The screen takes the new order and stays on the song it shows.
fn requeue(s: &mut Screen, ids: Vec<i64>, from: Option<String>) {
    let at = kde(&ids, kopia(&s.queue, s.pos.song), s.pos.song);
    s.queue = ids.into_iter().take(MAX_QUEUE).collect();
    s.from = from;
    s.pos = if at >= 0 { Pos { song: at, step: s.pos.step } } else { Pos { song: if s.queue.is_empty() { -1 } else { 0 }, step: -1 } };
}

/// A songbook or a programme was saved: every plátno loaded with it takes the new order and stays on the song it
/// shows, and the empty plátno of its place is loaded with it.
pub fn spevnik_zmeneny(id: i64) {
    let Some((name, ids)) = poradie(id) else { return };
    with(|st| {
        let codes: Vec<String> = st.screens.iter().map(|s| s.code.clone()).collect();
        for code in codes {
            let Some(i) = position(st, &code) else { continue };
            let s = &st.screens[i];
            let place = if s.queue.is_empty() { miesto_platna(&s.code) } else { None };
            let of_place = place.as_ref().is_some_and(|m| !ids.is_empty() && spevniky_platna(m.id).contains(&id));
            if s.kniha != Some(id) && !of_place {
                continue;
            }
            st.screens[i].kniha = Some(id);
            requeue(&mut st.screens[i], ids.clone(), Some(name.clone()));
            changed(st, &code, true);
        }
    });
}

/// Everything the plátno of a place can show without the server: its songbooks in their order and their slides.
pub fn zasoba_of(code: &str) -> Option<Value> {
    let (kniha, from, queue, owner) = with(|st| position(st, code).map(|i| {
        let s = &st.screens[i];
        (s.kniha, s.from.clone(), s.queue.clone(), s.owner)
    }))?;
    let m = miesto_platna(code)?;
    let smie = spevniky_platna(m.id);
    // (id, name, kedy, ids)
    let mut knihy: Vec<(i64, String, Option<String>, Vec<i64>)> = vec![];
    for b in songbooks_to_load().into_iter().filter(|b| smie.contains(&b.id)) {
        if let Some((_, ids)) = poradie(b.id).filter(|p| !p.1.is_empty()) {
            knihy.push((b.id, b.name, b.kedy, ids));
        }
    }
    // what is loaded now is there too, also when it came from a songbook of another place
    if let Some(k) = kniha.filter(|&k| k != 0) {
        if !queue.is_empty() && !knihy.iter().any(|x| x.0 == k) {
            knihy.insert(0, (k, from.unwrap_or_default(), None, queue.clone()));
        }
    }
    let mut all: Vec<i64> = vec![];
    for k in &knihy {
        for &id in &k.3 {
            if !all.contains(&id) {
                all.push(id);
            }
        }
    }
    let mut piesne = Map::new();
    for p in songs_of(&all, owner) {
        piesne.insert(p.id.to_string(), js::value(&p));
    }
    let mut piesne = Value::Object(piesne);
    js::settle(&mut piesne);
    let knihy: Vec<Value> = knihy
        .iter()
        .map(|k| js::object([("id", js::value(k.0)), ("name", js::value(&k.1)), ("kedy", js::value(&k.2)), ("ids", js::value(&k.3))]))
        .collect();
    Some(js::object([("knihy", Value::Array(knihy)), ("piesne", piesne)]))
}

/// The songs of a screen's program with chords, each in the key its songbook plays it in: what the musicians see.
pub fn akordy_of(code: &str) -> Option<Value> {
    let (prog, queue, owner, kniha) = with(|st| position(st, code).map(|i| {
        let s = &st.screens[i];
        (s.prog, s.queue.clone(), s.owner, s.kniha)
    }))?;
    let keys = match kniha.filter(|&k| k != 0) {
        Some(k) => songbook_keys(k),
        None => Rc::default(),
    };
    let ids: Vec<i64> = queue.iter().copied().filter(|&id| id > 0).collect();
    let rows: HashMap<i64, (String, Option<i64>)> = if ids.is_empty() {
        HashMap::new()
    } else {
        db::all(&format!("SELECT id, content, capo FROM songs WHERE id IN ({})", db::list(&ids)), params![], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, Option<i64>>(2)?)))
            .into_iter()
            .map(|(id, content, capo)| (id, (content, capo)))
            .collect()
    };
    let songs: Vec<Value> = songs_of(&queue, owner)
        .into_iter()
        .map(|p| {
            let row = rows.get(&p.id).filter(|_| !p.steps.is_empty());
            let Some((content, capo)) = row else {
                // a hymn, a prayer, and a song that is gone or private to someone else have only what is projected
                let content: String = p.steps.iter().map(|x| x.lines.join("\n")).collect::<Vec<_>>().join("\n\n");
                return js::object([("id", js::value(p.id)), ("title", js::value(&p.title)), ("artist", js::value(&p.artist)), ("key", Value::Null), ("kapo", js::value(0)), ("content", js::value(content))]);
            };
            // a songbook's key of 0 steps is the same as none
            let steps = keys.get(&p.id).filter(|k| !k.is_empty()).and_then(|k| steps_to(content, k)).unwrap_or(0);
            let (kapo, text) = if steps != 0 { (0, transpose_content(content, steps)) } else { (capo.unwrap_or(0), content.clone()) };
            js::object([
                ("id", js::value(p.id)),
                ("title", js::value(&p.title)),
                ("artist", js::value(&p.artist)),
                ("key", js::value(key_of(content, steps))),
                ("kapo", js::value(kapo)),
                ("content", js::value(text)),
            ])
        })
        .collect();
    Some(js::object([("prog", js::value(prog)), ("songs", Value::Array(songs))]))
}

/// The songs of a screen's program with their slides.
pub fn program_of(code: &str) -> Option<Value> {
    let (prog, queue, owner) = with(|st| position(st, code).map(|i| {
        let s = &st.screens[i];
        (s.prog, s.queue.clone(), s.owner)
    }))?;
    Some(js::object([("prog", js::value(prog)), ("songs", js::value(songs_of(&queue, owner)))]))
}

/// A song was saved: the screens that show it get the new words.
pub fn song_changed(song: i64) {
    with(|st| {
        let codes: Vec<String> = st.screens.iter().filter(|s| s.queue.contains(&song)).map(|s| s.code.clone()).collect();
        for code in codes {
            changed(st, &code, true);
        }
    });
}

/// What a program can be loaded from, with a songbook's day of the programme.
pub struct Songbook {
    pub id: i64,
    pub name: String,
    pub kedy: Option<String>,
}
/// What a program can be loaded from: the Masses and worship of these days by their day, then the songbooks, newest first.
pub fn songbooks_to_load() -> Vec<Songbook> {
    let all: Vec<(i64, String)> = db::all("SELECT id, name FROM songbooks WHERE public = 1 ORDER BY modified DESC", params![], |r| Ok((r.get(0)?, r.get(1)?)));
    let p = programy();
    let today = js::parse_day(&dnes());
    let day10 = |d: &str| d.get(..10).unwrap_or(d).to_string();
    let distance = |d: &str| match (js::parse_day(&day10(d)), today) {
        (Some(a), Some(b)) => (a - b).abs(),
        _ => i64::MAX,
    };
    let (mut with_day, rest): (Vec<(i64, String)>, Vec<(i64, String)>) = all.into_iter().partition(|(id, _)| p.contains_key(id));
    with_day.sort_by_key(|(id, _)| distance(&p[id].den));
    // the nearest day on top: that is the one being prepared or sung
    let mut list: Vec<Songbook> = with_day.into_iter().map(|(id, name)| Songbook { id, name, kedy: Some(datum(&day10(&p[&id].den))) }).collect();
    list.extend(rest.into_iter().map(|(id, name)| Songbook { id, name, kedy: None }));
    list
}

// ---- the controls of a screen ----

fn int(v: Option<&Value>) -> Option<i64> {
    match v? {
        Value::Number(n) => n.as_i64().or_else(|| n.as_f64().filter(|f| f.fract() == 0.0 && f.is_finite()).map(|f| f as i64)),
        _ => None,
    }
}
/// `String(v ?? '')`: a missing or null value is the empty text.
fn text_or_empty(v: Option<&Value>) -> String {
    match v {
        None | Some(Value::Null) => String::new(),
        Some(v) => js::text_of(v),
    }
}

/// Does what a controller or the screen itself asked. Moving through the program and hiding the words is open to
/// whoever has the code (the clicker plugged into the box by the projector has no account); the program, the look
/// and the name need someone signed in. Returns the new state, or a sentence saying why not.
pub fn apply(code: &str, raw: &Value, user: Option<&User>) -> Result<Stav, String> {
    with(|st| apply_in(st, code, raw, user))
}

fn apply_in(st: &mut State, code: &str, raw: &Value, user: Option<&User>) -> Result<Stav, String> {
    let Some(i) = position(st, code) else { return Err(NO_SCREEN_CODE.into()) };
    let o: Map<String, Value> = raw.as_object().cloned().unwrap_or_default();
    let op = o.get("op").and_then(Value::as_str);
    // another device projects here since: what this one did meanwhile without a signal is not for its plátno
    if let (Some(od), Some(z)) = (o.get("od").and_then(Value::as_str), st.screens[i].zariadenie.as_ref()) {
        if z.id != od {
            return Ok(stav_of(&st.subs, &st.screens[i]));
        }
    }
    match op {
        Some("set") => {
            if let Some(pos) = o.get("pos").filter(|p| js::truthy(p)) {
                let (Some(song), Some(step)) = (int(pos.get("song")), int(pos.get("step"))) else {
                    return Err("Neplatné miesto v programe.".into());
                };
                let co = o.get("co");
                let id = int(co.and_then(|c| c.get("id")));
                let queue = st.screens[i].queue.clone();
                let owner = st.screens[i].owner;
                if queue.is_empty() {
                    st.screens[i].pos = Pos { song: -1, step: -1 };
                } else if id.map_or(true, |x| queue.contains(&x)) {
                    // the order can have changed since the move was made: it goes to its song, and nowhere when that is gone
                    let at = match id {
                        None => song.max(0).min(queue.len() as i64 - 1),
                        Some(x) => {
                            let k = Kopia { id: x, n: int(co.and_then(|c| c.get("n"))).unwrap_or(0), z: int(co.and_then(|c| c.get("z"))).unwrap_or(0) };
                            kde(&queue, Some(k), song)
                        }
                    };
                    let steps = item_at(&queue, at).map_or(0, |one| songs_of(&[one], owner).first().map_or(0, |p| p.steps.len() as i64));
                    st.screens[i].pos = Pos { song: at, step: step.max(-1).min(steps) };
                }
            }
            if let Some(b) = o.get("blank").and_then(Value::as_bool) {
                st.screens[i].blank = b;
            }
            changed(st, code, false);
        }
        Some("premietac") => {
            // the device that projects at the place from now on; the code is enough, as for a clicker
            let id = text_or_empty(o.get("id"));
            if st.screens[i].owner.is_none() || !re!(r"^[\w-]{8,60}$").test(&id) {
                return Err("Neznáme zariadenie.".into());
            }
            let pred = js::number_of(o.get("pred").unwrap_or(&Value::Null));
            let pred = if pred.is_nan() { 0.0 } else { pred.max(0.0) };
            let kedy = js::now_ms() as f64 - pred;
            // another one was turned on here after this one, only this one could not say so sooner
            if let Some(z) = &st.screens[i].zariadenie {
                if z.id != id && z.kedy.unwrap_or(0.0) > kedy {
                    return Ok(stav_of(&st.subs, &st.screens[i]));
                }
            }
            let meno = js::slice16(&js::one_line(&text_or_empty(o.get("meno"))), 0, 40).to_string();
            let meno = if meno.is_empty() { "zariadenie".to_string() } else { meno };
            st.screens[i].zariadenie = Some(Zariadenie { id, meno, kedy: Some(kedy) });
            changed(st, code, false);
        }
        _ => {
            // the tablet by the altar picks among the songbooks of its own place without signing in
            let m = if op == Some("book") { miesto_platna(code) } else { None };
            let book_id = int(o.get("id")).unwrap_or(0);
            if user.is_none() && !m.as_ref().is_some_and(|m| spevniky_platna(m.id).contains(&book_id)) {
                return Err(SIGN_IN.into());
            }
            match op {
                Some("book") => {
                    let Some((name, ids)) = poradie(book_id) else { return Err("Taký spevník nemáme.".into()) };
                    requeue(&mut st.screens[i], ids, Some(name));
                    st.screens[i].kniha = Some(book_id);
                    st.screens[i].pos = Pos { song: if st.screens[i].queue.is_empty() { -1 } else { 0 }, step: -1 };
                    st.screens[i].blank = false;
                    changed(st, code, true);
                }
                Some("queue") => {
                    let ids: Option<Vec<i64>> = match o.get("ids") {
                        Some(Value::Array(a)) => Some(
                            a.iter()
                                .map(|v| js::number_of(v))
                                .filter(|n| n.is_finite() && n.fract() == 0.0 && *n != 0.0)
                                .map(|n| n as i64)
                                .collect(),
                        ),
                        _ => None,
                    };
                    let Some(ids) = ids else { return Err("Program neprišiel celý, skús to znova.".into()) };
                    let known = exists(&ids);
                    let from = st.screens[i].from.clone();
                    requeue(&mut st.screens[i], ids.into_iter().filter(|x| known.contains(x)).collect(), from);
                    st.screens[i].kniha = None;
                    changed(st, code, true);
                }
                Some("add") => {
                    if !exists(&[book_id]).contains(&book_id) {
                        return Err("Takú pieseň nemáme.".into());
                    }
                    // right after the song that is on now: that is where someone adds a song during the mass
                    let mut ids = st.screens[i].queue.clone();
                    let start = (st.screens[i].pos.song + 1).clamp(0, ids.len() as i64) as usize;
                    ids.insert(start, book_id);
                    let from = st.screens[i].from.clone();
                    requeue(&mut st.screens[i], ids, from);
                    st.screens[i].kniha = None;
                    changed(st, code, true);
                }
                Some("look") => set_look(st, code, i, &o)?,
                Some("name") => {
                    let name = js::slice16(&js::one_line(&text_or_empty(o.get("name"))), 0, 60).to_string();
                    if name.is_empty() {
                        return Err("Plátno potrebuje meno.".into());
                    }
                    st.screens[i].name = name;
                    changed(st, code, false);
                }
                _ => return Err("Neznámy pokyn.".into()),
            }
        }
    }
    Ok(stav_of(&st.subs, &st.screens[i]))
}

/// The look of a screen: its background, the words' darkening and size.
fn set_look(st: &mut State, code: &str, i: usize, o: &Map<String, Value>) -> Result<(), String> {
    let mut look = st.screens[i].look.clone();
    match o.get("url") {
        Some(Value::String(raw)) => {
            let url = js::slice16(js::trim(raw), 0, 500).to_string();
            if !url.is_empty() && !(url.starts_with("https://") || url.starts_with("/platno/")) {
                return Err("Adresa pozadia má začínať https://.".into());
            }
            look.url = url.clone();
            // the file this screen was given before is of no use once another address took its place
            if !url.starts_with(&format!("/platno/{code}/pozadie/")) {
                drop_backgrounds(code, "");
            }
            // an address says by its ending whether it is a video; an uploaded file says so itself
            if !url.is_empty() {
                look.bg = match o.get("bg").and_then(Value::as_str) {
                    Some(b @ ("video" | "obrazok")) => b.into(),
                    _ if re!(r"\.(mp4|webm|mov|m4v|ogv)(\?.*)?$", "i").test(&url) => "video".into(),
                    _ => "obrazok".into(),
                };
            } else if look.bg == "obrazok" || look.bg == "video" {
                look.bg = "cierna".into();
            }
        }
        _ => {
            if let Some(b) = o.get("bg").and_then(Value::as_str) {
                if BACKGROUNDS.contains(&b) {
                    look.bg = b.into();
                }
            }
        }
    }
    if (look.bg == "obrazok" || look.bg == "video") && look.url.is_empty() {
        return Err("Najprv zadaj adresu obrázka alebo videa.".into());
    }
    if let Some(t) = o.get("tma").and_then(Value::as_f64) {
        look.tma = ((t + 0.5).floor() as i64).clamp(0, 80);
    }
    if let Some(p) = o.get("pismo").and_then(Value::as_f64) {
        look.pismo = ((p + 0.5).floor() as i64).clamp(60, 100);
    }
    st.screens[i].look = look;
    changed(st, code, false);
    Ok(())
}

// ---- the slides of a song ----

#[derive(Serialize, Deserialize, Clone)]
pub struct Saved {
    pub text: String,
    pub by: String,
    pub at: String,
}

/// The slides someone saved for a song, None while it is projected from the draft.
pub fn saved_slides(song: i64) -> Option<Saved> {
    let v = SLIDES.read();
    let entry = v.get(song.to_string()).filter(|e| !e.is_null())?.clone();
    serde_json::from_value(entry).ok()
}

/// A zápis as it is kept: line ends and spaces tidied, at most a song's worth of text.
pub fn clean_slides(text: &str) -> Option<String> {
    let lines: Vec<String> = text.replace("\r\n", "\n").replace('\r', "\n").split('\n').map(js::one_line).collect();
    let out = re!(r"\n{3,}").sub(&lines.join("\n"), "\n\n");
    let out = js::trim(&out);
    (!out.is_empty() && js::len16(out) <= 30_000).then(|| format!("{out}\n"))
}

/// Saves the slides of a song; None goes back to the draft. Every screen with the song in its program reloads it.
pub fn save_slides(song: i64, text: Option<&str>, by: &str) {
    let mut everything = SLIDES.read();
    let map = everything.as_object_mut().expect("song-slides.json is an object");
    match text {
        Some(text) => {
            map.insert(song.to_string(), js::value(Saved { text: text.into(), by: by.into(), at: now() }));
        }
        None => {
            map.remove(&song.to_string());
        }
    }
    SLIDES.write(&everything);
    song_changed(song);
}

// ---- the backgrounds ----

fn backgrounds_dir() -> PathBuf {
    crate::db::file().parent().expect("the database has a folder").join("pozadia")
}
fn bg_type(ext: &str) -> Option<&'static str> {
    Some(match ext {
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        "webp" => "image/webp",
        "avif" => "image/avif",
        "mp4" | "m4v" => "video/mp4",
        "webm" => "video/webm",
        "mov" => "video/quicktime",
        _ => return None,
    })
}

/// Removes the background files of a screen, all but `keep`.
fn drop_backgrounds(code: &str, keep: &str) {
    let Ok(entries) = fs::read_dir(backgrounds_dir()) else { return };
    for e in entries.flatten() {
        let f = e.file_name().to_string_lossy().into_owned();
        if f != keep && (f.starts_with(&format!("{code}-")) || f == format!("{code}.part")) {
            let _ = fs::remove_file(e.path());
        }
    }
}

/// One piece of a picture or a video the controller sends as the screen's background: the server takes bodies up to
/// 512 kB, so a file comes in pieces, each saying where in the file it starts. With the last piece the file becomes
/// the screen's background and the one before it goes. Returns whether it is all there and how much has arrived, or
/// a sentence saying why not.
pub fn put_background(code: &str, user: Option<&User>, name: &str, size: f64, at: f64, piece: &[u8]) -> Result<(bool, i64), String> {
    with(|st| put_background_in(st, code, user, name, size, at, piece))
}
fn put_background_in(st: &mut State, code: &str, user: Option<&User>, name: &str, size: f64, at: f64, piece: &[u8]) -> Result<(bool, i64), String> {
    let Some(i) = position(st, code).filter(|&i| st.screens[i].owner.is_some()) else { return Err(NO_SCREEN_CODE.into()) };
    if user.is_none() {
        return Err(SIGN_IN.into());
    }
    let lower = name.to_lowercase();
    let ext = re!(r"\.([a-z0-9]+)$").find(&lower).map_or(String::new(), |m| m.get(1).to_string());
    let Some(kind) = bg_type(&ext) else {
        return Err("Pozadie môže byť obrázok (JPG, PNG, WebP, AVIF) alebo video (MP4, WebM, MOV).".into());
    };
    if size.fract() != 0.0 || size <= 0.0 || size > MAX_BACKGROUND {
        return Err("Súbor je priveľký, pozadie môže mať najviac 200 MB.".into());
    }
    if at.fract() != 0.0 || at < 0.0 || piece.is_empty() || at + piece.len() as f64 > size {
        return Err("Nahrávanie sa pokazilo, skús to znova.".into());
    }
    let dir = backgrounds_dir();
    fs::create_dir_all(&dir).expect("pozadia folder");
    let part = dir.join(format!("{code}.part"));
    if at == 0.0 {
        fs::write(&part, piece).expect("the background piece");
    } else if fs::metadata(&part).map_or(true, |m| m.len() as f64 != at) {
        return Err("Nahrávanie sa prerušilo, skús to znova.".into());
    } else {
        fs::OpenOptions::new().append(true).open(&part).and_then(|mut f| f.write_all(piece)).expect("the background piece");
    }
    let have = at as i64 + piece.len() as i64;
    if (have as f64) < size {
        return Ok((false, have));
    }
    let hex: String = js::random::<4>().iter().map(|b| format!("{b:02x}")).collect();
    let file = format!("{code}-{hex}.{ext}");
    fs::rename(&part, dir.join(&file)).expect("the background file");
    drop_backgrounds(code, &file);
    let look = &mut st.screens[i].look;
    look.url = format!("/platno/{code}/pozadie/{file}");
    look.bg = if kind.starts_with("video/") { "video" } else { "obrazok" }.into();
    changed(st, code, false);
    Ok((true, have))
}

/// A screen's background file as it is served: open to whoever has the address, as the box by the projector has no account.
pub fn background_file(code: &str, file: &str) -> Option<(PathBuf, &'static str, u64)> {
    let ext = re!(r"^[A-Z2-9]{6}-[0-9a-f]{8}\.([a-z0-9]+)$").find(file)?.get(1).to_string();
    let kind = bg_type(&ext)?;
    let full = backgrounds_dir().join(file);
    if !file.starts_with(&format!("{code}-")) || !full.exists() {
        return None;
    }
    let size = fs::metadata(&full).ok()?.len();
    Some((full, kind, size))
}

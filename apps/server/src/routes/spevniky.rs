//! Prehľad (/manager), a songbook and its page to print, and the two files the phone keeps the songbook in: /offline.json
//! says whether there is a new version, /spevnik.json gives the songs it asks for.
use serde_json::{Value, json};

use crate::ev::{Endpoint, End, Ev, Load, Page, Resp, error};
use crate::js;
use crate::manager::{songbook, songbook_sheets};
use crate::program::program;
use crate::spevnik::{manager_page, songbook_version, state, whole_songs};
use crate::spolocenstva::{kam_patri, upravi_spevnik};

pub const PAGES: &[&Page] = &[&MANAGER, &BOOK, &PRINT];
pub const ENDPOINTS: &[&Endpoint] = &[&OFFLINE, &SPEVNIK];

const MANAGER: Page = Page {
    id: "/manager",
    title: |_| "Spevníky, Partsheet".into(),
    load: Some(|_| Ok(manager_page())),
    actions: &[],
};

const BOOK: Page = Page {
    id: "/manager/[id=id]",
    title: |d| format!("{}, Partsheet", d["book"]["name"].as_str().unwrap_or_default()),
    load: Some(book_load),
    actions: &[],
};

const PRINT: Page = Page {
    id: "/manager/[id=id]/tlac",
    title: |d| format!("{}, {}", d["book"]["name"].as_str().unwrap_or_default(), if d["chords"].as_bool() == Some(true) { "akordy" } else { "texty" }),
    load: Some(print_load),
    actions: &[],
};

fn book_load(ev: &Ev) -> Load {
    let user = ev.user.as_ref();
    let id = ev.id();
    let Some(book) = songbook(id, user) else { return error(404, "Taký spevník nemáme.") };
    // with a private song in it the phone keeps no copy (service-worker/index.ts)
    if book.chapters.iter().any(|c| c.songs.iter().any(|s| !s.item.public)) {
        ev.set_header("x-partsheet-private", "1");
    }
    // its owner and the admins save the keys its songs are played in
    let kam = kam_patri(book.id);
    Ok(json!({
        "book": book,
        "kam": kam,
        "editable": upravi_spevnik(user, book.owner_id, book.id),
        "program": program(id, user),
    }))
}

// ?mod=chords: with chords; otherwise the words only. ?poradie=spevnik keeps the songbook's order, otherwise the page
// reorders the songs to fill the pages. A programme of a Mass or of worship always goes in its own order.
fn print_load(ev: &Ev) -> Load {
    let user = ev.user.as_ref();
    let id = ev.id();
    let Some(book) = songbook_sheets(id, user) else { return error(404, "Taký spevník nemáme.") };
    // with a private song in it the phone keeps no copy (service-worker/index.ts)
    if book.private {
        ev.set_header("x-partsheet-private", "1");
    }
    let polozky = program(id, user).map_or(Value::Null, |p| p["polozky"].clone());
    let chords = ev.q("mod").as_deref() == Some("chords");
    let keep = js::truthy(&polozky) || ev.q("poradie").as_deref() == Some("spevnik");
    Ok(json!({ "book": book, "polozky": polozky, "chords": chords, "keep": keep }))
}

// The service worker asks this whenever the app is opened: ?v= is the version of the songbook it has. The answer is short
// while nothing changed, otherwise it says which songs the phone needs (/spevnik.json) and brings the rest itself.
const OFFLINE: Endpoint = Endpoint {
    id: "/offline.json",
    get: Some(End::Now(|ev| Ok(Resp::json(&state(ev.user.as_ref(), ev.q("v").as_deref())).with("cache-control", "private, no-store")))),
    post: None,
};

// Whole public songs for the phone's copy, ?id=1,2,3: the ones it does not have yet or that changed.
const SPEVNIK: Endpoint = Endpoint {
    id: "/spevnik.json",
    get: Some(End::Now(|ev| {
        let ids: Vec<i64> = ev.q("id").unwrap_or_default().split(',').filter_map(js::integer).filter(|n| *n > 0).take(500).collect();
        Ok(Resp::json(&whole_songs(Some(&ids))).with("cache-control", "no-store").with("x-spevnik", &songbook_version()))
    })),
    post: None,
};

//! /, the library, signing in and out, Nastavenia, and the empty pages the phone opens without a signal.
use serde_json::{Value, json};

use crate::auth::{self, Password};
use crate::ev::{Act, End, Endpoint, Ev, Page, Resp, Stop, fail, redirect, soon};
use crate::{js, modes, songs};

pub const PAGES: &[&Page] = &[&HOME, &LIBRARY, &PRIHLASENIE, &ODHLASENIE, &NASTAVENIA, &OBAL];
pub const ENDPOINTS: &[&Endpoint] = &[&LIBRARY_JSON, &SEARCH_JSON];

/// / goes back to the last mode, Akordy the first time
const HOME: Page = Page {
    id: "/",
    title: |_| String::new(),
    load: Some(|ev| {
        let m = ev.cookie("mode").filter(|m| modes::is_mode(m)).unwrap_or("chords".into());
        redirect(307, format!("/{m}"))
    }),
    actions: &[],
};

/// The page loads /library.json itself (`kit::render`).
const LIBRARY: Page = Page {
    id: "/[mode=song]",
    title: |d| match d["q"].as_str() {
        Some(q) if !q.is_empty() => format!("„{q}“, Partsheet"),
        _ => "Knižnica, Partsheet".into(),
    },
    load: None,
    actions: &[],
};
const LIBRARY_JSON: Endpoint = Endpoint { id: "/library.json", get: Some(End::Now(|ev| Ok(Resp::json(&songs::library_page(ev))))), post: None };
/// The whole library with lyrics, searched by the songbook editor as someone types.
const SEARCH_JSON: Endpoint = Endpoint { id: "/search.json", get: Some(End::Now(|ev| Ok(Resp::json(&songs::search_index(ev.user.as_ref()))))), post: None };

/// Only a path on this site, so a link cannot send you elsewhere after signing in. The browser's own URL rules decide
/// (they drop tabs and newlines, read \ as /), and only the path goes on, percent-encoded.
fn back(ev: &Ev) -> Result<String, Stop> {
    let to = ev.q("spat").unwrap_or_default();
    if !to.starts_with('/') {
        return Ok("/".into());
    }
    let to = url::Url::parse(&ev.origin())?.join(&to)?;
    Ok(if to.origin().ascii_serialization() == ev.origin() { to[url::Position::BeforePath..].into() } else { "/".into() })
}
const PRIHLASENIE: Page = Page {
    id: "/prihlasenie",
    title: |_| "Prihlásenie, Partsheet".into(),
    load: Some(|ev| if ev.user.is_some() { redirect(303, back(ev)?) } else { Ok(json!({ "back": back(ev)? })) }),
    actions: &[("default", Act::Later(|ev| soon(async move {
        let form = ev.form()?;
        let (name, password) = (js::trim(form.text("username")), form.text("password"));
        let no = |status, why: &str| fail(status, json!({ "username": name, "error": why }));
        if name.is_empty() || password.is_empty() {
            return no(400, "Napíš meno aj heslo.");
        }
        match auth::check_password(name, password).await {
            Password::Down => no(503, "spevnik.mustangy.sk teraz neodpovedá, heslo sa nedá overiť. Skús o chvíľu."),
            Password::Wrong => no(400, "Nesprávne meno alebo heslo. Je to to isté ako na spevnik.mustangy.sk, aj veľké písmená."),
            Password::Unknown => no(400, "Tento účet Partsheet ešte nepozná. Pribudne po najbližšej synchronizácii so starou stránkou."),
            Password::Ok => {
                ev.set_cookie(auth::COOKIE, &auth::session_value(name), auth::MAX_AGE);
                redirect(303, back(&ev)?)
            }
        }
    })))],
};
const ODHLASENIE: Page = Page {
    id: "/odhlasenie",
    title: |_| String::new(),
    load: Some(|_| redirect(303, "/nastavenia")),
    actions: &[("default", Act::Now(|ev, _| {
        ev.set_cookie(auth::COOKIE, "", 0);
        redirect(303, "/nastavenia")
    }))],
};

/// od: the mode you came from, so the tab and the example card keep its colour
const NASTAVENIA: Page = Page {
    id: "/nastavenia",
    title: |_| "Nastavenia, Partsheet".into(),
    load: Some(|ev| {
        let od = ev.q("od").or_else(|| ev.cookie("mode"));
        let hide = ev.cookie("hide");
        Ok(json!({ "hide": modes::parse_hide(hide.as_deref()), "preview": songs::preview_song(), "mode": od.filter(|m| modes::is_mode(m)).unwrap_or("chords".into()) }))
    }),
    actions: &[],
};

const fn empty(id: &'static str) -> Page {
    Page { id, title: |_: &Value| String::new(), load: None, actions: &[] }
}
const OBAL: Page = empty("/obal");

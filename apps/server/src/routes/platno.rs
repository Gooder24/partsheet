//! The plátno pages and their addresses (apps/web/src/routes/platno, premietanie, miesta and the slides of a song).
use std::pin::Pin;

use bytes::Bytes;
use futures_util::Stream;
use serde_json::Value;

use crate::auth::User;
use crate::ev::{Act, Action, Answer, Done, End, Endpoint, Ev, Form, Load, Page, Resp, Stop, error, fail, redirect};
use crate::http::{Part, part};
use crate::js;
use crate::premietanie::{
    NO_SCREEN_CODE, SIGN_IN, Songbook, akordy_of, apply, background_file, claim, clean_code, clean_slides, daj_miestu, miesto_zmenene, new_screen,
    owns_screen, platno_miesta, premietac_miesta, program_of, put_background, remove_screen, save_slides, saved_slides, screen_stav, screens_of,
    songbooks_to_load, watch, zasoba_of,
};
use crate::shared::slides::{draft_slides, parse_slides, steps_of};
use crate::shared::vystup;
use crate::songs::song;
use crate::spolocenstva::{kam_patri, miesto, spevniky_miesta, uprav_miesto, upravi_miesto, vyber, zrus_miesto};

pub const PAGES: &[&Page] = &[&PLATNO, &PLATNO_KOD, &HUDOBNIK, &VYSTUP, &PREMIETANIE, &PREMIETANIE_KOD, &MIESTO, &SLAJDY];
pub const ENDPOINTS: &[&Endpoint] = &[&PLATNO_POST, &AKORDY, &MANIFEST, &POZADIE_POST, &POZADIE_SUBOR, &PROGRAM, &STAV, &ZASOBA];

// ---- helpers ----

fn host(ev: &Ev) -> String {
    ev.host()
}
/// `/prihlasenie?spat=<pathname and search>`, where a page sends someone who is not signed in
fn sign_in_here(ev: &Ev) -> Stop {
    Stop::Redirect(303, format!("/prihlasenie?spat={}", js::encode_uri_component(&format!("{}{}", ev.pathname(), ev.search()))))
}
/// `Number(searchParams.get('spevnik')) || null`
fn book_of(ev: &Ev) -> Option<i64> {
    ev.q("spevnik").map(|s| js::number(&s)).filter(|n| *n != 0.0 && !n.is_nan()).map(|n| n as i64)
}
/// `Number(form.get(name)) || null`
fn form_number(form: &Form, name: &str) -> Option<i64> {
    Some(js::number(form.text(name)) as i64).filter(|&n| n != 0)
}
/// The status a failed upload or move answers with.
fn status_of(msg: &str) -> u16 {
    if msg == NO_SCREEN_CODE {
        404
    } else if msg == SIGN_IN {
        401
    } else {
        400
    }
}
fn songbooks_json(list: Vec<Songbook>) -> Value {
    Value::Array(
        list.into_iter()
            .map(|b| match b.kedy {
                Some(kedy) => js::object([("id", js::value(b.id)), ("name", js::value(b.name)), ("kedy", js::value(kedy))]),
                None => js::object([("id", js::value(b.id)), ("name", js::value(b.name))]),
            })
            .collect(),
    )
}
/// The signed-in user of an action; otherwise a redirect to sign in, back to the page's path.
fn kto(ev: &Ev) -> Result<&User, Stop> {
    ev.user.as_ref().ok_or_else(|| Stop::Redirect(303, format!("/prihlasenie?spat={}", js::encode_uri_component(ev.pathname()))))
}
/// Where to go after an action: a path of this site, else the fallback.
fn back(asked: Option<String>, ev: &Ev, fallback: &str) -> String {
    let Some(s) = asked.filter(|s| s.starts_with('/')) else { return fallback.into() };
    let origin = ev.origin();
    match url::Url::parse(&origin).and_then(|base| base.join(&s)) {
        Ok(to) if to.origin().ascii_serialization() == origin => format!("{}{}", to.path(), to.query().filter(|q| !q.is_empty()).map_or(String::new(), |q| format!("?{q}"))),
        _ => fallback.into(),
    }
}

// ---- the screen's own page ----

fn platno_load(ev: &Ev) -> Load {
    let kod = clean_code(ev.kod());
    let stav = kod.as_deref().and_then(screen_stav);
    let name = stav.as_ref().map_or(String::new(), |s| s.name.clone());
    Ok(js::object([
        ("kod", js::value(kod.unwrap_or_else(|| ev.kod().to_string()))),
        ("known", js::value(stav.is_some())),
        ("name", js::value(name)),
        ("host", js::value(host(ev))),
    ]))
}
const PLATNO_KOD: Page = Page {
    id: "/platno/[kod]",
    title: |d| format!("{}, Partsheet", or_plate(d["name"].as_str().unwrap_or(""))),
    load: Some(platno_load),
    actions: &[],
};
fn or_plate(name: &str) -> &str {
    if name.is_empty() { "Plátno" } else { name }
}

const PLATNO: Page = Page { id: "/platno", title: |_| "Plátno, Partsheet".into(), load: None, actions: &[] };

fn hudobnik_load(ev: &Ev) -> Load {
    let kod = clean_code(ev.kod());
    let stav = kod.as_deref().and_then(screen_stav);
    match (kod, stav) {
        (Some(kod), Some(stav)) if stav.claimed => Ok(js::object([("kod", js::value(kod)), ("name", js::value(stav.name))])),
        _ => Err(Stop::Redirect(303, "/premietanie".into())),
    }
}
const HUDOBNIK: Page = Page {
    id: "/platno/[kod]/hudobnik",
    title: |d| format!("{}, pre hudobníkov, Partsheet", d["name"].as_str().unwrap_or("")),
    load: Some(hudobnik_load),
    actions: &[],
};

fn vystup_load(ev: &Ev) -> Load {
    let kod = clean_code(ev.kod());
    let known = kod.as_deref().is_some_and(|k| screen_stav(k).is_some());
    let ako = if ev.q("ako").as_deref() == Some("plne") { "plne" } else { "dole" };
    Ok(js::object([
        ("kod", js::value(kod.unwrap_or_else(|| ev.kod().to_string()))),
        ("known", js::value(known)),
        ("ako", js::value(ako)),
        ("pozadie", js::value(vystup::pozadie(ev.q("pozadie").as_deref()))),
    ]))
}
const VYSTUP: Page = Page { id: "/platno/[kod]/vystup", title: |_| "Plátno, výstup, Partsheet".into(), load: Some(vystup_load), actions: &[] };

// ---- the musicians' and the production's data ----

fn akordy(ev: &Ev) -> Answer {
    match akordy_of(ev.kod()) {
        Some(v) => Ok(Resp::json(&v).with("cache-control", "no-store")),
        None => error(404, NO_SCREEN_CODE),
    }
}
const AKORDY: Endpoint = Endpoint { id: "/platno/[kod]/akordy.json", get: Some(End::Now(akordy)), post: None };

fn program(ev: &Ev) -> Answer {
    match program_of(ev.kod()) {
        Some(v) => Ok(Resp::json(&v).with("cache-control", "no-store")),
        None => error(404, NO_SCREEN_CODE),
    }
}
const PROGRAM: Endpoint = Endpoint { id: "/platno/[kod]/program.json", get: Some(End::Now(program)), post: None };

fn zasoba(ev: &Ev) -> Answer {
    match zasoba_of(ev.kod()) {
        Some(v) => Ok(Resp::json(&v).with("cache-control", "no-store")),
        None => error(404, "Toto plátno nepatrí miestu."),
    }
}
const ZASOBA: Endpoint = Endpoint { id: "/platno/[kod]/zasoba.json", get: Some(End::Now(zasoba)), post: None };

fn manifest(ev: &Ev) -> Answer {
    let Some(kod) = clean_code(ev.kod()) else { return error(404, NO_SCREEN_CODE) };
    let Some(stav) = screen_stav(&kod) else { return error(404, NO_SCREEN_CODE) };
    let name = if stav.name.is_empty() { "Plátno".to_string() } else { stav.name };
    let icons: Vec<Value> = [192, 512]
        .iter()
        .map(|n| {
            js::object([
                ("src", js::value(format!("/icon-{n}.png"))),
                ("sizes", js::value(format!("{n}x{n}"))),
                ("type", js::value("image/png")),
                ("purpose", js::value("any maskable")),
            ])
        })
        .collect();
    let v = js::object([
        ("name", js::value(format!("Premietanie, {name}"))),
        ("short_name", js::value(&name)),
        ("lang", js::value("sk")),
        ("id", js::value(format!("/platno/{kod}"))),
        ("start_url", js::value(format!("/platno/{kod}?premietac=1"))),
        ("scope", js::value("/platno/")),
        ("display", js::value("fullscreen")),
        ("orientation", js::value("landscape")),
        ("background_color", js::value("#000000")),
        ("theme_color", js::value("#000000")),
        ("icons", Value::Array(icons)),
    ]);
    Ok(Resp::json(&v).with("content-type", "application/manifest+json").with("cache-control", "no-cache"))
}
const MANIFEST: Endpoint = Endpoint { id: "/platno/[kod]/manifest.webmanifest", get: Some(End::Now(manifest)), post: None };

// ---- the screen's live state and moves ----

fn stav_get(ev: &Ev) -> Answer {
    let kod = ev.kod();
    let Some(teraz) = screen_stav(kod) else { return error(404, NO_SCREEN_CODE) };
    // ?raz: the state as it is now, without a stream
    if ev.q("raz").is_some() {
        return Ok(Resp::json(&teraz).with("cache-control", "no-store"));
    }
    let ako = ev.q("ako").unwrap_or_default();
    let ovladac = matches!(ako.as_str(), "ovladac" | "hudobnik" | "vystup");
    let stream: Pin<Box<dyn Stream<Item = Bytes>>> = match watch(kod, ovladac) {
        Some(w) => Box::pin(w),
        None => Box::pin(futures_util::stream::empty()),
    };
    Ok(Resp::events("text/event-stream", stream).with("cache-control", "no-store, no-transform"))
}
fn stav_post(ev: &Ev) -> Answer {
    let raw = js::parse_bytes(&ev.body).unwrap_or(Value::Null);
    match apply(ev.kod(), &raw, ev.user.as_ref()) {
        Ok(stav) => Ok(Resp::json(&stav)),
        Err(msg) => error(status_of(&msg), msg),
    }
}
const STAV: Endpoint = Endpoint { id: "/platno/[kod]/stav", get: Some(End::Now(stav_get)), post: Some(End::Now(stav_post)) };

fn pozadie_post(ev: &Ev) -> Answer {
    // a plain body, which another site cannot send with the visitor's session
    if !ev.header("content-type").unwrap_or("").starts_with("application/octet-stream") {
        return error(415, "Pozadie sa posiela ako súbor.");
    }
    let name = ev.q("name").unwrap_or_default();
    let number = |key: &str| ev.q(key).map_or(0.0, |s| js::number(&s));
    match put_background(ev.kod(), ev.user.as_ref(), &name, number("size"), number("at"), &ev.body) {
        Ok((done, at)) => Ok(Resp::json(&js::object([("done", js::value(done)), ("at", js::value(at))]))),
        Err(msg) => error(status_of(&msg), msg),
    }
}
const POZADIE_POST: Endpoint = Endpoint { id: "/platno/[kod]/pozadie", get: None, post: Some(End::Now(pozadie_post)) };

fn pozadie_subor(ev: &Ev) -> Answer {
    let Some((path, kind, size)) = background_file(ev.kod(), ev.subor()) else { return error(404, "Také pozadie nie je.") };
    let mut resp = match part(ev.header("range").unwrap_or(""), size) {
        Part::All => Resp::new(200).file(&path, 0, size)?,
        Part::Of(from, to) => Resp::new(206).file(&path, from, to - from + 1)?.with("content-range", &format!("bytes {from}-{to}/{size}")),
        Part::Outside => return Ok(Resp::new(416).with("content-range", &format!("bytes */{size}"))),
    };
    resp = resp.with("content-type", kind).with("accept-ranges", "bytes").with("cache-control", "public, max-age=31536000, immutable");
    Ok(resp)
}
const POZADIE_SUBOR: Endpoint = Endpoint { id: "/platno/[kod]/pozadie/[subor]", get: Some(End::Now(pozadie_subor)), post: None };

fn platno_post(_ev: &Ev) -> Answer {
    Ok(Resp::json(&js::object([("kod", js::value(new_screen()))])))
}
const PLATNO_POST: Endpoint = Endpoint { id: "/platno", get: None, post: Some(End::Now(platno_post)) };

// ---- the controller of a plátno ----

fn premietanie_load(ev: &Ev) -> Load {
    let Some(user) = ev.user.as_ref() else { return Err(sign_in_here(ev)) };
    let book = book_of(ev);
    // a songbook that has its place goes right to the place's projector, unless someone wants another one (?ine)
    let kam = book.map(kam_patri);
    let place = kam.as_ref().and_then(|k| k["miesto"]["id"].as_i64()).filter(|_| ev.q("ine").is_none());
    if let (Some(place), Some(book)) = (place, book) {
        if let Some(doma) = platno_miesta(place, user) {
            return Err(Stop::Redirect(303, format!("/premietanie/{doma}?spevnik={book}")));
        }
    }
    let vy = vyber(user, None);
    let miesta: Vec<Value> = vy["miesta"]
        .as_array()
        .cloned()
        .unwrap_or_default()
        .into_iter()
        .map(|mut m| {
            let id = m["id"].as_i64().unwrap_or(0);
            if let Value::Object(o) = &mut m {
                o.insert("premietac".into(), premietac_miesta(id).unwrap_or(Value::Null));
            }
            m
        })
        .collect();
    Ok(js::object([
        ("screens", Value::Array(screens_of(user))),
        ("miesta", Value::Array(miesta)),
        ("book", js::value(book)),
        ("host", js::value(host(ev))),
    ]))
}

fn miesto_action(ev: &Ev, form: &Form) -> Action {
    let Some(user) = ev.user.as_ref() else { return redirect(303, "/prihlasenie?spat=/premietanie") };
    let kod = platno_miesta(js::number(form.text("id")) as i64, user);
    let book = book_of(ev);
    let to = match kod {
        Some(k) => format!("/premietanie/{k}{}", book.map_or(String::new(), |b| format!("?spevnik={b}"))),
        None => "/premietanie".into(),
    };
    redirect(303, to)
}
fn pridat_action(ev: &Ev, form: &Form) -> Action {
    let Some(user) = ev.user.as_ref() else {
        return fail(401, js::object([("kod", js::value("")), ("name", js::value("")), ("error", js::value("Najprv sa prihlás."))]));
    };
    let typed = form.text("kod").to_string();
    let name = form.text("name").to_string();
    let Some(kod) = clean_code(&typed) else {
        return fail(400, js::object([("kod", js::value(&typed)), ("name", js::value(&name)), ("error", js::value("Kód má šesť znakov, tak ako ho ukazuje obrazovka."))]));
    };
    let book = book_of(ev);
    let miesto_id = form_number(form, "miesto");
    let problem = match miesto_id {
        Some(m) => daj_miestu(&kod, m, user),
        None => claim(&kod, user, &name),
    };
    if let Some(problem) = problem {
        return fail(404, js::object([("kod", js::value(&typed)), ("name", js::value(&name)), ("error", js::value(problem))]));
    }
    let target = match miesto_id {
        Some(m) => platno_miesta(m, user).unwrap_or_else(|| "null".into()),
        None => kod,
    };
    redirect(303, format!("/premietanie/{target}{}", book.map_or(String::new(), |b| format!("?spevnik={b}"))))
}
const PREMIETANIE: Page = Page {
    id: "/premietanie",
    title: |_| "Premietanie, Partsheet".into(),
    load: Some(premietanie_load),
    actions: &[("miesto", Act::Now(miesto_action)), ("pridat", Act::Now(pridat_action))],
};

fn premietanie_kod_load(ev: &Ev) -> Load {
    let Some(user) = ev.user.as_ref() else { return Err(sign_in_here(ev)) };
    let kod = clean_code(ev.kod());
    let stav = kod.as_deref().and_then(screen_stav);
    // a code nobody took over yet is taken over on the page before this one
    let (Some(kod), Some(stav)) = (kod, stav) else { return Err(Stop::Redirect(303, "/premietanie".into())) };
    if !stav.claimed {
        return Err(Stop::Redirect(303, "/premietanie".into()));
    }
    // one address for a screen, however its code was typed
    if kod != ev.kod() {
        return Err(Stop::Redirect(307, format!("/premietanie/{kod}{}", ev.search())));
    }
    let own = stav.miesto.is_none() && owns_screen(&kod, user);
    Ok(js::object([
        ("kod", js::value(&kod)),
        ("name", js::value(&stav.name)),
        ("own", js::value(own)),
        ("books", songbooks_json(songbooks_to_load())),
        ("book", js::value(book_of(ev))),
        ("host", js::value(host(ev))),
    ]))
}
fn pustit_action(ev: &Ev, _form: &Form) -> Action {
    if let (Some(user), Some(kod)) = (ev.user.as_ref(), clean_code(ev.kod())) {
        remove_screen(&kod, user);
    }
    redirect(303, "/premietanie")
}
const PREMIETANIE_KOD: Page = Page {
    id: "/premietanie/[kod]",
    title: |d| format!("{}, premietanie, Partsheet", d["name"].as_str().unwrap_or("")),
    load: Some(premietanie_kod_load),
    actions: &[("pustit", Act::Now(pustit_action))],
};

// ---- one place ----

fn miesto_load(ev: &Ev) -> Load {
    let Some(m) = miesto(ev.id()) else { return error(404, "Také miesto nemáme.") };
    let user = ev.user.as_ref();
    let zrusi = user.is_some_and(|u| u.admin || m.vytvoril == u.id);
    let premietac = match user {
        Some(_) => premietac_miesta(m.id).unwrap_or(Value::Null),
        None => Value::Null,
    };
    Ok(js::object([
        ("id", js::value(m.id)),
        ("meno", js::value(&m.meno)),
        ("druh", js::value(&m.druh)),
        ("adresa", js::value(&m.adresa)),
        ("upravi", js::value(upravi_miesto(&m, user))),
        ("zrusi", js::value(zrusi)),
        ("premietac", premietac),
        ("spevniky", spevniky_miesta(m.id)),
        ("host", js::value(host(ev))),
    ]))
}
fn premietat_action(ev: &Ev, _form: &Form) -> Action {
    let user = kto(ev)?;
    let Some(kod) = platno_miesta(ev.id(), user) else { return error(404, "Také miesto nemáme.") };
    redirect(303, format!("/platno/{kod}?premietac=1"))
}
fn pripravit_action(ev: &Ev, _form: &Form) -> Action {
    let user = kto(ev)?;
    platno_miesta(ev.id(), user);
    Ok(Done::Ok(None))
}
fn obrazovka_action(ev: &Ev, form: &Form) -> Action {
    let user = kto(ev)?;
    let typed = form.text("kod").to_string();
    let problem = match clean_code(&typed) {
        Some(kod) => daj_miestu(&kod, ev.id(), user),
        None => Some("Kód má šesť znakov, tak ako ho ukazuje obrazovka.".into()),
    };
    if let Some(problem) = problem {
        return fail(400, js::object([("co", js::value("obrazovka")), ("kod", js::value(&typed)), ("error", js::value(problem))]));
    }
    Ok(Done::Ok(Some(js::object([("co", js::value("obrazovka")), ("kod", js::value("")), ("error", js::value(""))]))))
}
fn upravit_action(ev: &Ev, form: &Form) -> Action {
    let user = kto(ev)?;
    let (meno, druh, adresa) = (form.text("meno"), form.text("druh"), form.text("adresa"));
    if let Err(problem) = uprav_miesto(ev.id(), user, meno, druh, adresa) {
        return fail(400, js::object([("co", js::value("upravit")), ("kod", js::value("")), ("error", js::value(problem))]));
    }
    let m = miesto(ev.id());
    miesto_zmenene(m.as_ref().and_then(|m| m.platno.as_deref()), m.as_ref().map(|m| m.meno.as_str()));
    Ok(Done::Ok(Some(js::object([("co", js::value("upravit")), ("kod", js::value("")), ("error", js::value(""))]))))
}
fn zrusit_action(ev: &Ev, _form: &Form) -> Action {
    let user = kto(ev)?;
    let platno = miesto(ev.id()).and_then(|m| m.platno);
    if let Err(problem) = zrus_miesto(ev.id(), user) {
        return fail(400, js::object([("co", js::value("upravit")), ("kod", js::value("")), ("error", js::value(problem))]));
    }
    miesto_zmenene(platno.as_deref(), None);
    redirect(303, "/spolocenstva")
}
const MIESTO: Page = Page {
    id: "/miesta/[id=id]",
    title: |d| format!("{}, Partsheet", d["meno"].as_str().unwrap_or("")),
    load: Some(miesto_load),
    actions: &[
        ("premietat", Act::Now(premietat_action)),
        ("pripravit", Act::Now(pripravit_action)),
        ("obrazovka", Act::Now(obrazovka_action)),
        ("upravit", Act::Now(upravit_action)),
        ("zrusit", Act::Now(zrusit_action)),
    ],
};

// ---- the slides of a song ----

fn slajdy_load(ev: &Ev) -> Load {
    let Some(user) = ev.user.as_ref() else { return Err(sign_in_here(ev)) };
    let Some(s) = song(ev.id(), Some(user)) else { return error(404, "Takú pieseň nemáme.") };
    if !s.item.public {
        ev.set_header("x-partsheet-private", "1");
    }
    let saved = saved_slides(s.item.id);
    let draft = draft_slides(&s.content);
    let text = saved.as_ref().map_or_else(|| draft.clone(), |x| x.text.clone());
    Ok(js::object([
        ("id", js::value(s.item.id)),
        ("title", js::value(&s.item.title)),
        ("artist", js::value(&s.item.artist)),
        ("text", js::value(text)),
        ("draft", js::value(&draft)),
        ("saved", js::value(saved.as_ref().map(|x| js::object([("by", js::value(&x.by)), ("at", js::value(&x.at))])))),
        ("back", js::value(back(ev.q("spat"), ev, &format!("/{}/song/{}", ev.mode(), s.item.id)))),
    ]))
}

fn slajdy_uloz(ev: &Ev, form: &Form) -> Action {
    let typed = form.text("text").to_string();
    let Some(user) = ev.user.as_ref() else {
        return fail(401, js::object([("text", js::value(&typed)), ("error", js::value("Najprv sa prihlás."))]));
    };
    if song(ev.id(), Some(user)).is_none() {
        return fail(404, js::object([("text", js::value(&typed)), ("error", js::value("Takú pieseň nemáme."))]));
    }
    let Some(text) = clean_slides(&typed) else {
        return fail(400, js::object([("text", js::value(&typed)), ("error", js::value("Zápis je prázdny alebo priveľký."))]));
    };
    let parsed = parse_slides(&text);
    if steps_of(&parsed).is_empty() {
        let problem = parsed.problems.first().cloned().unwrap_or_else(|| "V zápise nie je čo premietať.".into());
        return fail(400, js::object([("text", js::value(&typed)), ("error", js::value(problem))]));
    }
    save_slides(ev.id(), Some(&text), &user.username);
    let to = back(form.get("spat").map(str::to_string), ev, &format!("/{}/song/{}", ev.mode(), ev.id()));
    redirect(303, to)
}

fn slajdy_navrh(ev: &Ev, form: &Form) -> Action {
    let typed = form.text("text").to_string();
    let Some(user) = ev.user.as_ref() else {
        return fail(401, js::object([("text", js::value(&typed)), ("error", js::value("Najprv sa prihlás."))]));
    };
    if song(ev.id(), Some(user)).is_none() {
        return fail(404, js::object([("text", js::value(&typed)), ("error", js::value("Takú pieseň nemáme."))]));
    }
    save_slides(ev.id(), None, &user.username);
    let to = back(form.get("spat").map(str::to_string), ev, "");
    let target = if to.is_empty() { ev.pathname().to_string() } else { format!("{}?spat={}", ev.pathname(), js::encode_uri_component(&to)) };
    redirect(303, target)
}

const SLAJDY: Page = Page {
    id: "/[mode=song]/song/[id=id]/slajdy",
    title: |d| format!("Slajdy: {}, Partsheet", d["title"].as_str().unwrap_or("")),
    load: Some(slajdy_load),
    actions: &[("uloz", Act::Now(slajdy_uloz)), ("navrh", Act::Now(slajdy_navrh))],
};

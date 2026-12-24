//! Communities and places, a community's page, its invitation, and making and changing a songbook.
use std::collections::BTreeMap;

use serde_json::{Value, json};

use crate::auth::User;
use crate::ev::{Act, Action, Done, Endpoint, Ev, Form, Page, Stop, error, fail, redirect};
use crate::premietanie::spevnik_zmeneny;
use crate::program_store::programy;
use crate::songbook_edit::{ForEdit, SongbookEdit, clean_songbook, remove_songbook, save_songbook, songbook_for_edit};
use crate::spolocenstva::{
    KamPoslane, clean_kam, je_clen, ludia, nastav_spravcu, nova_pozvanka, odist, odober_clena, odstrani_spevnik, podla_pozvanky, prehlad, pridaj_clena, prijmi_pozvanku, spevniky_spolocenstva,
    spolocenstvo, spravuje, uloz_kam, uprav_spolocenstvo, upravi_spevnik, vyber, zaloz_miesto, zaloz_spolocenstvo, zrus_spolocenstvo,
};
use crate::{db, js};

pub const PAGES: &[&Page] = &[&PREHLAD, &SPOLOCENSTVO, &POZVANKA, &NOVY, &UPRAVIT];
pub const ENDPOINTS: &[&Endpoint] = &[];

// Every community and every place. Anyone may look, whoever is signed in makes a new one.
const PREHLAD: Page = Page {
    id: "/spolocenstva",
    title: |_| "Spoločenstvá a miesta, Partsheet".into(),
    load: Some(|ev| Ok(prehlad(ev.user.as_ref()))),
    actions: &[
        ("spolocenstvo", Act::Now(|ev, f| zaloz(ev, f, "spolocenstvo", "/spolocenstva", |u| zaloz_spolocenstvo(u, f.text("meno"), f.text("popis"))))),
        ("miesto", Act::Now(|ev, f| zaloz(ev, f, "miesto", "/miesta", |u| zaloz_miesto(u, f.text("meno"), f.text("druh"), f.text("adresa"))))),
    ],
};
fn zaloz(ev: &Ev, f: &Form, co: &str, kam: &str, sprav: impl FnOnce(&User) -> Result<i64, String>) -> Action {
    let Some(user) = &ev.user else { return redirect(303, "/prihlasenie?spat=/spolocenstva") };
    match sprav(user) {
        Ok(id) => redirect(303, format!("{kam}/{id}")),
        Err(e) => fail(400, json!({ "co": co, "meno": f.text("meno"), "error": e })),
    }
}

// One community: its songbooks for everyone, its people and the invitation only for its members.
const SPOLOCENSTVO: Page = Page {
    id: "/spolocenstva/[id=id]",
    title: |d| format!("{}, Partsheet", d["meno"].as_str().unwrap_or_default()),
    load: Some(|ev| {
        let Some(s) = spolocenstvo(ev.id()) else { return error(404, "Také spoločenstvo nemáme.") };
        let user = ev.user.as_ref();
        let (clen, smie) = (je_clen(&s, user), spravuje(&s, user));
        let dnu = clen || smie;
        Ok(json!({
            "id": s.id, "meno": s.meno, "popis": s.popis, "pocet": s.clenovia.len(), "clen": clen, "spravuje": smie, "ja": user.map(|u| u.id),
            "ludia": dnu.then(|| ludia(&s)), "pozvanka": dnu.then(|| format!("{}/pozvanka/{}", ev.origin(), s.pozvanka)), "spevniky": spevniky_spolocenstva(s.id),
        }))
    }),
    actions: &[
        ("upravit", Act::Now(|ev, f| zmena(ev, "upravit", None, |id, u| uprav_spolocenstvo(id, u, f.text("meno"), f.text("popis"))))),
        ("pridat", Act::Now(|ev, f| zmena(ev, "ludia", None, |id, u| pridaj_clena(id, u, f.text("koho"))))),
        ("odobrat", Act::Now(|ev, f| zmena(ev, "ludia", None, |id, u| odober_clena(id, u, js::number(f.text("kto")), f.text("meno"))))),
        ("spravca", Act::Now(|ev, f| zmena(ev, "ludia", None, |id, u| nastav_spravcu(id, u, js::number(f.text("kto")), f.text("meno"), f.get("ano") == Some("1"))))),
        ("pozvanka", Act::Now(|ev, _| zmena(ev, "pozvanka", None, nova_pozvanka))),
        ("odist", Act::Now(|ev, _| zmena(ev, "ludia", Some("/spolocenstva"), odist))),
        ("zrusit", Act::Now(|ev, _| zmena(ev, "upravit", Some("/spolocenstva"), zrus_spolocenstvo))),
    ],
};
/// Each action is one change; a sentence that says why not comes back to the place it was asked from.
fn zmena(ev: &Ev, co: &str, kam: Option<&str>, f: impl FnOnce(i64, &User) -> Result<(), String>) -> Action {
    match (f(ev.id(), ev.signed()?), kam) {
        (Err(e), _) => fail(400, json!({ "co": co, "error": e })),
        (_, Some(kam)) => redirect(303, kam),
        _ => Ok(Done::Ok(Some(json!({ "co": co, "error": "" })))),
    }
}

// The link a community sends to its people: whoever opens it and is signed in joins with one press.
const NEPLATI: &str = "Táto pozvánka už neplatí. Vypýtaj si novú.";
const POZVANKA: Page = Page {
    id: "/pozvanka/[kod]",
    title: |d| format!("Pozvánka: {}, Partsheet", d["meno"].as_str().unwrap_or_default()),
    load: Some(|ev| {
        let Some(s) = podla_pozvanky(ev.kod()) else { return error(404, NEPLATI) };
        if je_clen(&s, ev.user.as_ref()) {
            return redirect(303, format!("/spolocenstva/{}", s.id));
        }
        Ok(json!({ "meno": s.meno, "popis": s.popis }))
    }),
    actions: &[("default", Act::Now(|ev, _| match prijmi_pozvanku(ev.kod(), ev.signed()?) {
        Some(id) => redirect(303, format!("/spolocenstva/{id}")),
        None => error(404, NEPLATI),
    }))],
};

// anyone signed in may make a songbook; it is theirs to change afterwards
const NOVY: Page = Page {
    id: "/manager/novy",
    title: |_| "Nový spevník, Partsheet".into(),
    load: Some(|ev| Ok(json!({ "kde": vyber(ev.signed()?, None) }))),
    actions: &[("default", Act::Now(|ev, form| {
        let user = ev.signed()?;
        match poslane(form, user, None) {
            Ok((edit, kam)) => uloz(user, &edit, &kam, None),
            Err(e) => fail(400, json!({ "error": e })),
        }
    }))],
};
fn poslane(form: &Form, user: &User, id: Option<i64>) -> Result<(SongbookEdit, KamPoslane), String> {
    Ok((clean_songbook(form)?, clean_kam(form, user, id)?))
}
fn uloz(user: &User, edit: &SongbookEdit, kam: &KamPoslane, id: Option<i64>) -> Action {
    let id = save_songbook(user, edit, id);
    uloz_kam(user, kam, id);
    spevnik_zmeneny(id);
    redirect(303, format!("/manager/{id}"))
}

fn allowed(ev: &Ev) -> Result<(ForEdit, &User), Stop> {
    let id = ev.id();
    let Some(book) = songbook_for_edit(id) else { return error(404, "Taký spevník nemáme.") };
    let user = ev.signed()?;
    if !upravi_spevnik(Some(user), book.owner_id, id) {
        return error(403, "Spevník mení len jeho spoločenstvo, ten, kto ho spravuje, alebo správca.");
    }
    Ok((book, user))
}
/// a programme has an editor of its own, which keeps its prayers and its day
fn nie_program(id: i64) -> Result<(), Stop> {
    if programy().contains_key(&id) { redirect(303, format!("/manager/{id}/program")) } else { Ok(()) }
}
const UPRAVIT: Page = Page {
    id: "/manager/[id=id]/upravit",
    title: |d| format!("Upraviť {}, Partsheet", d["book"]["name"].as_str().unwrap_or_default()),
    load: Some(|ev| {
        let id = ev.id();
        nie_program(id)?;
        let (book, user) = allowed(ev)?;
        let ids: Vec<i64> = book.edit["chapters"].as_array().into_iter().flatten().flat_map(|c| c["songs"].as_array().into_iter().flatten().filter_map(Value::as_i64)).collect();
        // titles of the songs already in, also private ones of others, so the list says what each row is
        let known: BTreeMap<i64, Value> = db::all(&format!("SELECT id, title, artist FROM songs WHERE id IN ({})", db::list(&ids)), [], |r| {
            Ok((r.get(0)?, json!({ "title": r.get::<_, String>(1)?, "artist": r.get::<_, Option<String>>(2)? })))
        }).into_iter().collect();
        let kde = vyber(user, Some(id));
        let bez = kde["spolocenstvo"].is_null();
        Ok(json!({ "id": book.id, "book": book.edit, "known": known, "hidden": book.hidden, "kde": kde, "bez": bez, "odstrani": odstrani_spevnik(Some(user), book.owner_id, id) }))
    }),
    actions: &[
        ("ulozit", Act::Now(|ev, form| {
            let (_, user) = allowed(ev)?;
            let id = ev.id();
            nie_program(id)?;
            match poslane(form, user, Some(id)) {
                Ok((edit, kam)) => uloz(user, &edit, &kam, Some(id)),
                Err(e) => fail(400, json!({ "error": e })),
            }
        })),
        ("odstranit", Act::Now(|ev, _| {
            let (book, user) = allowed(ev)?;
            if !odstrani_spevnik(Some(user), book.owner_id, book.id) {
                return error(403, "Spevník odstráni len ten, kto ho založil, alebo kto spravuje spoločenstvo.");
            }
            remove_songbook(user, book.id);
            redirect(303, "/manager")
        })),
    ],
};

//! /zoznam, the catalogue of songs. Anyone may look, filter and play; what changes the catalogue is for someone signed in.
use serde_json::{Value, json};

use crate::auth::User;
use crate::ev::{Act, Action, Done, Endpoint, Ev, Form, Page, fail, redirect};
use crate::shared::zoznam::Stav;
use crate::zoznam::{Zmena, daj_verdikt, dalsia_na_overenie, detail, dopln_odkaz, filter_z, nahodna_na_pocuvanie, pas, prirad_clena, spoj, zacni_pocuvat, zmen_poznamku, zmen_stav, zoznam};
use crate::{js, re};

pub const PAGES: &[&Page] = &[&ZOZNAM];
pub const ENDPOINTS: &[&Endpoint] = &[];

const ZOZNAM: Page = Page {
    id: "/zoznam",
    title: |_| "Zoznam kresťanských piesní, Partsheet".into(),
    load: Some(|ev| {
        // the page differs with who is signed in and changes under many hands
        ev.set_header("cache-control", "private, no-store");
        let user = ev.user.as_ref();
        let f = filter_z(ev);
        let z = zoznam(user, &f);
        let vybrana = f.p.as_deref().filter(|p| !p.is_empty()).and_then(|p| detail(user, p));
        let je = vybrana.is_some();
        // a wide screen always has a song open beside the list
        let otvorena = vybrana.or_else(|| z.riadky.first().and_then(|r| detail(user, &r.key)));
        let mut d = json!({ "f": { "q": f.q, "vyskyt": f.vyskyt, "stav": f.stav, "kto": f.kto, "p": f.p, "strana": f.strana.map(js::num) } });
        if let Value::Object(z) = js::value(z) {
            d.as_object_mut().unwrap().extend(z);
        }
        d["pas"] = pas(user);
        d["vybrana"] = json!(je);
        d["detail"] = json!(otvorena);
        Ok(d)
    }),
    actions: &[
        ("stav", Act::Now(|ev, form| zmena(ev, form, |user, key| match Stav::of(form.text("stav")) {
            Some(stav) => zmen_stav(user, key, stav),
            None => Err("Vyber stav.".into()),
        }))),
        ("clen", Act::Now(|ev, form| zmena(ev, form, |user, key| {
            prirad_clena(user, key, if form.has("ja") { &user.username } else if form.has("nikto") { "" } else { form.text("clen") })
        }))),
        ("poznamka", Act::Now(|ev, form| zmena(ev, form, |user, key| zmen_poznamku(user, key, form.text("poznamka"))))),
        ("odkaz", Act::Now(|ev, form| zmena(ev, form, |user, key| dopln_odkaz(user, key, form.text("odkaz"))))),
        // what is not a number is 0
        ("spoj", Act::Now(|ev, form| zmena(ev, form, |user, key| spoj(user, key, js::number(form.text("piesen")) as i64)))),
        ("pocuvaj", Act::Now(|ev, form| zmena(ev, form, zacni_pocuvat))),
        ("verdikt", Act::Now(|ev, form| zmena(ev, form, |user, key| daj_verdikt(user, key, form.text("verdikt"))))),
        ("nahodna", Act::Now(|ev, _| {
            let Some(user) = &ev.user else { return redirect(303, "/prihlasenie?spat=/zoznam") };
            let Some(key) = nahodna_na_pocuvanie(user) else { return fail(400, json!({ "chyba": "Všetky nahrávky už niekto vypočul.", "co": "nahodna" })) };
            // the row was there a moment ago
            let _ = zacni_pocuvat(user, &key);
            redirect(303, format!("/zoznam?p={}", js::encode_uri_component(&key)))
        })),
        ("dalsia", Act::Now(|ev, _| {
            let Some(user) = &ev.user else { return redirect(303, "/prihlasenie?spat=/zoznam") };
            match dalsia_na_overenie(user) {
                Some(id) => redirect(303, format!("/chords/song/{id}/kontrola")),
                None => fail(400, json!({ "chyba": "Na overenie teraz nič nemáš. Overovať môžeš svoje piesne, správca všetky.", "co": "dalsia" })),
            }
        })),
    ],
};

/// One change of the row the form names; a sentence that says why not comes back with the name of the action.
fn zmena(ev: &Ev, form: &Form, f: impl FnOnce(&User, &str) -> Zmena) -> Action {
    let Some(user) = &ev.user else { return redirect(303, "/prihlasenie?spat=%2Fzoznam") };
    match f(user, form.text("key")) {
        Ok(()) => Ok(Done::Ok(Some(json!({ "ok": true })))),
        Err(chyba) => fail(400, json!({ "chyba": chyba, "co": re!(r"\/(\w+)").find(&ev.search()).map_or("", |m| m.get(1)) })),
    }
}

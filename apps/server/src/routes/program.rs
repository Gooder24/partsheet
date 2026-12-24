//! The pages of a programme: where a song fits, and putting a programme together, opening and saving it.
use serde_json::{Value, json};

use crate::auth::{User, can_edit};
use crate::edit::owner_of;
use crate::ev::{Act, Endpoint, Ev, Page, Stop, error, fail, redirect};
use crate::js;
use crate::premietanie::spevnik_zmeneny;
use crate::program::{clean_program, odstran_program, pre_pripravu, program, programme, uloz_program};
use crate::shared::program::typy::Piesen;
use crate::spolocenstva::{clean_kam, odstrani_spevnik, uloz_kam, upravi_spevnik, vyber};
use crate::zaradenie::{clean_zaradenie, save_zaradenie, zaradenie_piesne};

pub const PAGES: &[&Page] = &[&ZARADENIE, &NOVY, &PROGRAM];
pub const ENDPOINTS: &[&Endpoint] = &[];

/// Whoever may change the song says where it fits, in the Mass and in worship.
fn allowed_piesen(ev: &Ev) -> Result<(&User, (Piesen, bool)), Stop> {
    let user = ev.signed()?;
    let id = ev.id();
    let Some(p) = zaradenie_piesne(id, Some(user)) else { return error(404, "Takú pieseň nemáme.") };
    if !can_edit(Some(user), owner_of(id)) {
        return error(403, "Kam sa pieseň hodí, určuje ten, kto ju pridal, alebo správca.");
    }
    Ok((user, p))
}

// Where a song fits in the Mass and in worship, for the programmes the computer proposes.
const ZARADENIE: Page = Page {
    id: "/[mode=song]/song/[id=id]/zaradenie",
    title: |d| format!("Na čo sa hodí {}, Partsheet", d["piesen"]["title"].as_str().unwrap_or_default()),
    load: Some(|ev| {
        let (_, (p, clovek)) = allowed_piesen(ev)?;
        if p.sukromna {
            ev.set_header("x-partsheet-private", "1");
        }
        let mut piesen = js::value(&p);
        piesen["clovek"] = json!(clovek);
        Ok(json!({ "piesen": piesen }))
    }),
    actions: &[
        ("ulozit", Act::Now(|ev, form| {
            let (user, _) = allowed_piesen(ev)?;
            save_zaradenie(user, ev.id(), Some(clean_zaradenie(form)));
            redirect(303, format!("/{}/song/{}", ev.mode(), ev.id()))
        })),
        // back to what the computer says
        ("navrh", Act::Now(|ev, _| {
            let (user, _) = allowed_piesen(ev)?;
            save_zaradenie(user, ev.id(), None);
            redirect(303, format!("/{}/song/{}", ev.mode(), ev.id()))
        })),
    ],
};

// anyone signed in may put a programme together; it is theirs to change afterwards
const NOVY: Page = Page {
    id: "/manager/novy-program",
    title: |_| "Nová omša alebo chvály, Partsheet".into(),
    load: Some(|ev| {
        let user = ev.signed()?;
        let mut d = pre_pripravu(user, None);
        d["kde"] = vyber(user, None);
        Ok(d)
    }),
    actions: &[("default", Act::Now(|ev, form| {
        let user = ev.signed()?;
        let (edit, kam) = (clean_program(form, user, None), clean_kam(form, user, None));
        let edit = match edit {
            Ok(e) => e,
            Err(e) => return fail(400, json!({ "error": e })),
        };
        let kam = match kam {
            Ok(k) => k,
            Err(e) => return fail(400, json!({ "error": e })),
        };
        let id = uloz_program(user, edit, None);
        uloz_kam(user, &kam, id);
        spevnik_zmeneny(id);
        redirect(303, format!("/manager/{id}"))
    }))],
};

/// The programme an address names, if this person may change it: its community's, or a manager's, or an admin's.
fn allowed_program(ev: &Ev) -> Result<(crate::program::Programme, &User), Stop> {
    let id = ev.id();
    let Some(p) = programme(id, ev.user.as_ref()) else { return error(404, "Taký program nemáme.") };
    let user = ev.signed()?;
    if !upravi_spevnik(Some(user), p.owner_id, id) {
        return error(403, "Program mení len jeho spoločenstvo, ten, kto ho spravuje, alebo správca.");
    }
    Ok((p, user))
}

const PROGRAM: Page = Page {
    id: "/manager/[id=id]/program",
    title: |d| format!("Upraviť {}, Partsheet", d["program"]["name"].as_str().unwrap_or_default()),
    load: Some(|ev| {
        let (p, user) = allowed_program(ev)?;
        let id = ev.id();
        let kde = vyber(user, Some(id));
        let bez = kde.get("spolocenstvo") == Some(&Value::Null);
        let odstrani = odstrani_spevnik(Some(user), p.owner_id, id);
        let mut d = json!({ "program": program(id, Some(user)) });
        if let Value::Object(pre) = pre_pripravu(user, Some(id)) {
            for (k, v) in pre {
                d[k.as_str()] = v;
            }
        }
        d["kde"] = kde;
        d["bez"] = json!(bez);
        d["odstrani"] = json!(odstrani);
        Ok(d)
    }),
    actions: &[
        ("ulozit", Act::Now(|ev, form| {
            let (_, user) = allowed_program(ev)?;
            let id = ev.id();
            let (edit, kam) = (clean_program(form, user, Some(id)), clean_kam(form, user, Some(id)));
            let edit = match edit {
                Ok(e) => e,
                Err(e) => return fail(400, json!({ "error": e })),
            };
            let kam = match kam {
                Ok(k) => k,
                Err(e) => return fail(400, json!({ "error": e })),
            };
            uloz_program(user, edit, Some(id));
            uloz_kam(user, &kam, id);
            spevnik_zmeneny(id);
            redirect(303, format!("/manager/{id}"))
        })),
        ("odstranit", Act::Now(|ev, _| {
            let (p, user) = allowed_program(ev)?;
            let id = ev.id();
            if !odstrani_spevnik(Some(user), p.owner_id, id) {
                return error(403, "Program odstráni len ten, kto ho založil, alebo kto spravuje spoločenstvo.");
            }
            odstran_program(user, id);
            redirect(303, "/manager")
        })),
    ],
};

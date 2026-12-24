//! Port of lib/server/kalendar.ts. Today is `subor::dnes()`.
use std::collections::HashMap;

use serde::Deserialize;

use super::den::plus_dni;
use super::typy::{Citania, Den};

#[derive(Deserialize)]
struct Slavenie {
    n: String,
    r: String,
    #[serde(default)]
    f: String,
    p: Option<i64>,
}
#[derive(Deserialize)]
struct Citanie {
    c: Option<Vec<String>>,
    z: Option<String>,
    e: Option<String>,
    sk: Option<i64>,
    o: Option<String>,
    t: Option<Vec<String>>,
}
#[derive(Deserialize)]
struct Kalendar {
    slavenia: HashMap<String, Slavenie>,
    citania: HashMap<String, Citanie>,
    dni: HashMap<String, String>,
}

thread_local! {
    static KALENDAR: &'static Kalendar = Box::leak(Box::new(
        serde_json::from_str(include_str!("../../../../web/src/lib/server/kalendar.json")).expect("kalendar.json"),
    ));
}

/// One day by its key ("2026-12-24", its evening Mass "2026-12-24v"), None when the calendar does not have it.
pub fn den(kluc: &str) -> Option<Den> {
    let k = KALENDAR.with(|k| *k);
    let zapis = k.dni.get(kluc)?;
    let parts: Vec<&str> = zapis.split('|').collect();
    let at = |i: usize| parts.get(i).copied().unwrap_or("");
    let (id, rok, obdobie, dalsie, nazov, farba) = (at(0), at(1), at(2), at(3), at(4), at(5));
    let s = &k.slavenia[id];
    let c = k.citania.get(&format!("{id}|{rok}")).or_else(|| k.citania.get(id));
    Some(Den {
        d: crate::js::slice16(kluc, 0, 10).to_string(),
        vecer: kluc.ends_with('v'),
        id: id.into(),
        nazov: if nazov.is_empty() { s.n.clone() } else { nazov.into() },
        stupen: s.r.clone(),
        farba: if farba.is_empty() { s.f.clone() } else { farba.into() },
        obdobie: obdobie.into(),
        rok: rok.into(),
        prikazany: s.p.is_some_and(|p| p != 0),
        dalsie: if dalsie.is_empty() { vec![] } else { dalsie.split(',').map(|x| k.slavenia[x].n.clone()).collect() },
        citania: c.and_then(|c| {
            let e = c.e.as_ref().filter(|e| !e.is_empty())?;
            Some(Citania { c: c.c.clone().unwrap_or_default(), z: c.z.clone().unwrap_or_default(), e: e.clone(), sk: c.sk })
        }),
        evanjelium: c.and_then(|c| c.o.clone()).unwrap_or_default(),
        temy: c.and_then(|c| c.t.clone()).unwrap_or_default(),
    })
}

/// Every day from one date to another, each with its evening Mass after it.
pub fn dni_medzi(od: &str, po: &str) -> Vec<Den> {
    let mut l = vec![];
    let mut d = od.to_string();
    while d.as_str() <= po {
        for k in [d.clone(), format!("{d}v")] {
            l.extend(den(&k));
        }
        d = plus_dni(&d, 1);
    }
    l
}

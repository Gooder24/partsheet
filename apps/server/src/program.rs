//! Port of lib/server/program.ts: a programme as its page shows it, the list on Prehľad, and saving one.
use std::cmp::Ordering;
use std::collections::{BTreeMap, HashMap, HashSet};

use serde::Serialize;
use serde_json::{Value, json};

use crate::auth::User;
use crate::ev::Form;
use crate::program_store::{Ulozena, Ulozeny, programy, zapis_program};
use crate::shared::program::den::{datum, den_tyzdna, kluc_dna, ma_omsu, meno_dna, plus_dni};
use crate::shared::program::jks::nazov as jks_nazov;
use crate::shared::program::kalendar::{den, dni_medzi};
use crate::shared::program::modlitby::modlitba;
use crate::shared::program::typy::{Den, TEMY, TYPY, dlzky, je_kluc, popis, suhrn};
use crate::songbook_edit::{Chapter, SongbookEdit, remove_songbook, save_songbook};
use crate::songbook_keys::{replace_songbook_keys, songbook_keys};
use crate::songs::{SongListItem, Viewer, decorate_ids};
use crate::subor::dnes;
use crate::zaradenie::{piesne, slovenska_tonina};
use crate::{db, js, re};

const CELY: &str = "Program neprišiel celý, skús ho uložiť znova.";
const CUDZIA: &str = "Súkromná pieseň";
const ZMAZANA: &str = "Pieseň už nie je v spevníku";

/// A programme as its page and the editor show it: the saved one, with its day, its songbook's name and owner.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Programme {
    pub typ: String,
    pub den: Den,
    pub druh: String,
    pub dlzka: f64,
    pub tema: String,
    pub meno: String,
    pub polozky: Vec<Polozka>,
    pub id: i64,
    pub name: String,
    pub owner_id: Option<i64>,
    pub owner: Option<String>,
}

/// A line of a programme as its page shows it: the saved line, with the song's title and key as they are now.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Polozka {
    miesto: String,
    nazov: String,
    min: f64,
    druh: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    id: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    modlitba: Option<String>,
    t: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    a: Option<String>,
    preco: Vec<String>,
    /// the key it is played in, null without chords
    #[serde(skip_serializing_if = "Option::is_none")]
    k: Option<Option<String>>,
    /// the key it is written in, when the programme moves it
    #[serde(skip_serializing_if = "Option::is_none")]
    pk: Option<Option<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    na_kontrolu: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    mozno: Option<bool>,
}

fn polozka(x: &Ulozena, vidi: &HashMap<i64, SongListItem>, tony: &HashMap<i64, Option<String>>, keys: &BTreeMap<i64, String>) -> Polozka {
    let mut r = Polozka {
        miesto: x.miesto.clone(),
        nazov: x.nazov.clone(),
        min: x.min,
        druh: x.druh.clone(),
        id: x.id,
        modlitba: x.modlitba.clone(),
        t: x.t.clone(),
        a: x.a.clone(),
        preco: vec![],
        k: None,
        pk: None,
        na_kontrolu: None,
        mozno: None,
    };
    let Some(id) = x.id.filter(|i| *i != 0).filter(|_| x.druh == "piesen") else {
        if x.druh == "jks" || x.druh == "prazdne" {
            r.mozno = Some(true);
        }
        return r;
    };
    match vidi.get(&id) {
        None => {
            r.druh = "prazdne".into();
            r.id = None;
            r.t = if tony.contains_key(&id) { CUDZIA } else { ZMAZANA }.into();
            r.a = Some(String::new());
            r.mozno = Some(true);
        }
        Some(s) => {
            let pk = tony.get(&id).cloned().flatten();
            let k = keys.get(&id).cloned().or_else(|| pk.clone());
            r.t = s.title.clone();
            r.a = Some(s.artist.clone().unwrap_or_default());
            if k != pk {
                r.pk = Some(pk);
            }
            r.k = Some(k);
            if s.needs_review {
                r.na_kontrolu = Some(true);
            }
            r.mozno = Some(true);
        }
    }
    r
}

/// A programme as this person may see it; None when there is none with that id.
pub fn programme(id: i64, viewer: Viewer) -> Option<Programme> {
    let p = programy().get(&id).cloned()?;
    let d = den(&p.den)?;
    let (name, owner_id, owner) = db::one("SELECT b.name, b.owner_id, u.name AS owner FROM songbooks b LEFT JOIN users u ON u.id = b.owner_id WHERE b.id = ?", [id], |r| {
        Ok((r.get::<_, String>(0)?, r.get::<_, Option<i64>>(1)?, r.get::<_, Option<String>>(2)?))
    })?;
    let ids: Vec<i64> = p.polozky.iter().filter(|x| x.druh == "piesen").filter_map(|x| x.id.filter(|i| *i != 0)).collect();
    let keys = songbook_keys(id);
    let vidi: HashMap<i64, SongListItem> = decorate_ids(&ids, viewer).into_iter().map(|s| (s.id, s)).collect();
    let tony: HashMap<i64, Option<String>> = if ids.is_empty() {
        HashMap::new()
    } else {
        db::all(&format!("SELECT id, content FROM songs WHERE id IN ({})", db::list(&ids)), [], |r| Ok((r.get::<_, i64>(0)?, slovenska_tonina(&r.get::<_, String>(1)?)))).into_iter().collect()
    };
    let owner = js::trim(owner.as_deref().unwrap_or("")).split(js::is_space).next().filter(|w| !w.is_empty()).map(String::from);
    Some(Programme {
        typ: p.typ.clone(),
        den: d,
        druh: p.druh.clone(),
        dlzka: p.dlzka,
        tema: p.tema.clone(),
        meno: p.meno.clone(),
        polozky: p.polozky.iter().map(|x| polozka(x, &vidi, &tony, &keys)).collect(),
        id,
        name,
        owner_id,
        owner,
    })
}
/// `program(id, viewer)` as the page gets it: the JSON, numbers as JavaScript writes them.
pub fn program(id: i64, viewer: Viewer) -> Option<Value> {
    programme(id, viewer).map(|p| {
        let mut v = js::value(p);
        js::settle(&mut v);
        v
    })
}

/// The coming days from the nearest one, then the past ones from the last.
fn podla_dna(a: &str, b: &str) -> Ordering {
    let teraz = dnes();
    let (pride_a, pride_b) = (a >= teraz.as_str(), b >= teraz.as_str());
    if pride_a != pride_b {
        if pride_a { Ordering::Less } else { Ordering::Greater }
    } else if pride_a {
        a.cmp(b)
    } else {
        b.cmp(a)
    }
}
/// Every programme for the list on Prehľad, the next one first: `[{ id, name, typ, d, farba, obsah }]`.
pub fn zoznam_programov() -> Vec<Value> {
    let mena: HashMap<i64, String> = db::all("SELECT id, name FROM songbooks WHERE public = 1", [], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?))).into_iter().collect();
    let mut l: Vec<(i64, String, Value)> = programy()
        .iter()
        .filter_map(|(id, p)| {
            let d = den(&p.den)?;
            let lines: Vec<(&str, f64)> = p.polozky.iter().map(|x| (x.druh.as_str(), x.min)).collect();
            let v = json!({ "id": id, "name": mena.get(id).cloned().unwrap_or_default(), "typ": p.typ, "d": d.d, "farba": d.farba, "obsah": suhrn(&lines, &p.typ) });
            Some((*id, d.d, v))
        })
        .collect();
    l.sort_by(|a, b| podla_dna(&a.1, &b.1).then(b.0.cmp(&a.0)));
    l.into_iter().map(|x| x.2).collect()
}

#[derive(Serialize)]
struct Minuly {
    id: i64,
    d: String,
    piesne: Vec<i64>,
}
/// What the editor puts a programme together from, for this person. `id` is the programme being edited.
pub fn pre_pripravu(user: &User, id: Option<i64>) -> Value {
    let teraz = dnes();
    let (od, po, od130) = (plus_dni(&teraz, -60), plus_dni(&teraz, 400), plus_dni(&teraz, -130));
    let mut dni = dni_medzi(&od, &po);
    // an old programme opens with its own day, also when the others start later
    if let Some(u) = id.and_then(|i| programme(i, Some(user))) {
        if !dni.iter().any(|x| kluc_dna(x) == kluc_dna(&u.den)) {
            dni.push(u.den);
        }
    }
    let minule: Vec<Minuly> = programy()
        .iter()
        .filter(|(i, p)| Some(**i) != id && p.den.as_str() >= od130.as_str() && p.den.as_str() <= po.as_str())
        .map(|(i, p)| Minuly {
            id: *i,
            d: js::slice16(&p.den, 0, 10).to_string(),
            piesne: p.polozky.iter().filter(|x| x.druh == "piesen").filter_map(|x| x.id.filter(|n| *n != 0)).collect(),
        })
        .collect();
    json!({ "dnes": teraz, "dni": dni, "minule": minule, "piesne": piesne(Some(user), None) })
}

/// A programme the editor sent, checked, with the keys its songs are played in.
pub struct ProgramEdit {
    pub ulozeny: Ulozeny,
    pub tony: BTreeMap<i64, String>,
}

fn text_or_empty(v: Option<&Value>) -> String {
    match v {
        Some(x) if !x.is_null() => js::text_of(x),
        _ => String::new(),
    }
}
/// `Number(v)` of a field; NaN when the field is missing.
fn num(v: Option<&Value>) -> f64 {
    v.map_or(f64::NAN, js::number_of)
}
/// One line of text, at most `max` characters, as the editor's text fields are kept.
fn veta(v: Option<&Value>, max: usize) -> String {
    js::slice16(&js::one_line(&text_or_empty(v)), 0, max).to_string()
}
/// What a programme says of itself in its songbook: "Omša, nedeľa 20. 12. 2026", or "Adorácia, 20. 12. 2026"'s day.
fn popis_programu(typ: &str, d: &Den) -> String {
    let s = if typ == "omsa" { format!("{}, {} {}", popis(TYPY, "omsa"), den_tyzdna(&d.d), datum(&d.d)) } else { format!("{}, {}", den_tyzdna(&d.d), d.nazov) };
    js::slice16(&s, 0, 500).to_string()
}

/// The programme a form sent, checked; a sentence saying what is wrong otherwise. `id` is the programme being edited.
pub fn clean_program(form: &Form, user: &User, id: Option<i64>) -> Result<ProgramEdit, String> {
    let raw = js::parse(form.text("program")).filter(|v| v.is_object()).ok_or_else(|| CELY.to_string())?;
    let typ = match raw.get("typ") {
        Some(Value::String(t)) if je_kluc(TYPY, t) => t.clone(),
        _ => return Err(CELY.into()),
    };
    let riadky = match raw.get("polozky") {
        Some(Value::Array(a)) => a,
        _ => return Err(CELY.into()),
    };
    let d = den(&text_or_empty(raw.get("den"))).ok_or("Taký deň v kalendári nie je.")?;
    if typ == "omsa" && !ma_omsu(&d) {
        return Err(format!("{}: v tento deň sa omša neslávi, program sa nedá uložiť.", d.nazov));
    }
    if riadky.is_empty() {
        return Err("Program je prázdny.".into());
    }
    if riadky.len() > 60 {
        return Err("Program má najviac 60 položiek.".into());
    }
    let ids: Vec<i64> = riadky
        .iter()
        .filter(|x| x.get("druh").and_then(Value::as_str) == Some("piesen"))
        .filter_map(|x| js::whole(num(x.get("id")).trunc()).filter(|n| *n > 0))
        .collect();
    // a song that is already in the programme stays, also when this editor cannot see it
    let mut smu: HashSet<i64> = decorate_ids(&ids, Some(user)).into_iter().map(|s| s.id).collect();
    if let Some(p) = id.and_then(|i| programy().get(&i).cloned()) {
        smu.extend(p.polozky.iter().filter_map(|x| x.id));
    }

    let ton = re!(r"^[A-H](#|b|s)?m?$");
    let miesto_re = re!(r"^[a-z0-9_]{1,30}$");
    let mut polozky: Vec<Ulozena> = vec![];
    let mut tony: BTreeMap<i64, String> = BTreeMap::new();
    let mut miesta: HashSet<String> = HashSet::new();
    for x in riadky {
        let miesto = text_or_empty(x.get("miesto"));
        if !miesto_re.test(&miesto) || !miesta.insert(miesto.clone()) {
            return Err(CELY.into());
        }
        // Math.min(120, Math.max(0, Math.trunc(Number(x.min)) || 0))
        let m = num(x.get("min")).trunc();
        let min = (if m.is_nan() { 0.0 } else { m }).max(0.0).min(120.0);
        let nazov = veta(x.get("nazov"), 60);
        let cislo = num(x.get("id")).trunc();
        let t = veta(x.get("t"), 200);
        let a = veta(x.get("a"), 200);
        match x.get("druh").and_then(Value::as_str).unwrap_or("") {
            "piesen" => {
                if !js::whole(cislo).is_some_and(|c| smu.contains(&c)) {
                    return Err(format!("Pieseň „{t}“ už v spevníku nie je, vyber inú."));
                }
                let c = cislo as i64;
                if let (Some(k), Some(pk)) = (x.get("k").and_then(Value::as_str), x.get("pk").and_then(Value::as_str)) {
                    if k != pk && ton.test(k) {
                        tony.insert(c, k.to_string());
                    }
                }
                polozky.push(Ulozena { miesto, nazov, min, druh: "piesen".into(), id: Some(c), modlitba: None, t, a: Some(a) });
            }
            "jks" => {
                let n = -cislo;
                let nazov_jks = jks_nazov(n).ok_or_else(|| format!("Číslo JKS {} nepoznám.", js::show(n)))?;
                polozky.push(Ulozena {
                    miesto,
                    nazov,
                    min,
                    druh: "jks".into(),
                    id: Some(cislo as i64),
                    modlitba: None,
                    t: nazov_jks.into(),
                    a: Some(format!("JKS {}", js::show(n))),
                });
            }
            "modlitba" => {
                let key = x.get("modlitba").and_then(Value::as_str).unwrap_or_default();
                let Some(m) = modlitba(key) else { return Err(CELY.into()) };
                polozky.push(Ulozena { miesto, nazov, min, druh: "modlitba".into(), id: None, modlitba: Some(key.into()), t: m.t.into(), a: None });
            }
            druh @ ("text" | "ticho" | "prazdne") => polozky.push(Ulozena { miesto, nazov, min, druh: druh.into(), id: None, modlitba: None, t, a: Some(a) }),
            _ => return Err(CELY.into()),
        }
    }
    let dl = num(raw.get("dlzka"));
    Ok(ProgramEdit {
        ulozeny: Ulozeny {
            typ: typ.clone(),
            den: kluc_dna(&d),
            druh: if raw.get("druh").and_then(Value::as_str) == Some("liturgicke") { "liturgicke" } else { "mladeznicke" }.into(),
            dlzka: if dlzky(&typ).iter().any(|k| *k as f64 == dl) { dl } else { 60.0 },
            tema: match raw.get("tema").and_then(Value::as_str) {
                Some(t) if je_kluc(TEMY, t) => t.into(),
                _ => String::new(),
            },
            meno: veta(raw.get("meno"), 120),
            polozky,
        },
        tony,
    })
}

/// Saves a programme; without an id it is a new one owned by the user. Returns its id.
pub fn uloz_program(user: &User, edit: ProgramEdit, id: Option<i64>) -> i64 {
    let ProgramEdit { ulozeny: p, tony } = edit;
    let d = den(&p.den).expect("the day was checked");
    let chapters: Vec<Chapter> = p
        .polozky
        .iter()
        .filter_map(|x| {
            let song = x.id.filter(|i| *i != 0)?;
            (x.druh == "piesen").then(|| Chapter { name: x.nazov.replace(',', ""), songs: vec![song], from: None })
        })
        .collect();
    let edit = SongbookEdit {
        name: if p.meno.is_empty() { meno_dna(&p.typ, &d) } else { p.meno.clone() },
        description: popis_programu(&p.typ, &d),
        chapters: if chapters.is_empty() { vec![Chapter { name: String::new(), songs: vec![], from: None }] } else { chapters },
    };
    let kniha = save_songbook(user, &edit, id);
    zapis_program(kniha, &p);
    replace_songbook_keys(kniha, &tony.into_iter().collect::<Vec<_>>());
    kniha
}

/// Takes a programme off the site, as a songbook is taken off.
pub fn odstran_program(user: &User, id: i64) {
    remove_songbook(user, id);
}

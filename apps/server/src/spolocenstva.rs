//! Port of lib/server/spolocenstva.ts: communities, places, and which songbook belongs where (data/spolocenstva.json).
use std::collections::{BTreeMap, HashMap, HashSet};

use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD as B64};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::auth::{self, User};
use crate::ev::Form;
use crate::subor::{Subor, now};
use crate::{db, js};

const FILE: Subor = Subor { name: "spolocenstva.json", empty: r#"{"spolocenstva":[],"miesta":[],"spevniky":{}}"# };
const NIE: &str = "Toto môže len ten, kto spoločenstvo spravuje.";

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Clen {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub id: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meno: Option<String>,
    pub spravca: bool,
}
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Spolocenstvo {
    pub id: i64,
    pub meno: String,
    pub popis: String,
    pub clenovia: Vec<Clen>,
    pub pozvanka: String,
    pub vytvoril: i64,
    pub kedy: String,
}
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Miesto {
    pub id: i64,
    pub meno: String,
    pub druh: String,
    pub adresa: String,
    pub platno: Option<String>,
    pub vytvoril: i64,
    pub kedy: String,
}
#[derive(Serialize, Deserialize, Clone, Copy)]
struct Zaradeny {
    spolocenstvo: i64,
    miesto: Option<i64>,
}
#[derive(Serialize, Deserialize)]
struct Data {
    spolocenstva: Vec<Spolocenstvo>,
    miesta: Vec<Miesto>,
    spevniky: BTreeMap<i64, Zaradeny>,
}

fn read() -> Data {
    serde_json::from_value(FILE.read()).unwrap_or_else(|e| panic!("spolocenstva.json: {e}"))
}
/// One change of the file: written unless `f` says why not.
fn zmen<T>(f: impl FnOnce(&mut Data) -> Result<T, String>) -> Result<T, String> {
    let mut s = read();
    let out = f(&mut s)?;
    FILE.write(&js::value(&s));
    Ok(out)
}
/// A change that is written whatever `f` found.
fn zapis(f: impl FnOnce(&mut Data)) {
    let mut s = read();
    f(&mut s);
    FILE.write(&js::value(&s));
}
fn dalsie(ids: impl Iterator<Item = i64>) -> i64 {
    ids.fold(0, i64::max) + 1
}
/// `veta(v, max)`: one line, cut to `max` characters of JavaScript.
fn veta(v: &str, max: usize) -> String {
    js::slice16(&js::one_line(v), 0, max).to_string()
}
fn rovnake(a: &str, b: &str) -> bool {
    js::compare_base(a, b).is_eq()
}
fn novy_kod() -> String {
    B64.encode(js::random::<9>())
}
/// jeDruh: one of the kinds of place
pub fn je_druh(x: &str) -> bool {
    matches!(x, "kostol" | "kaplnka" | "klubovna" | "skola" | "ine")
}

// ---- who may do what ----

pub fn je_clen(s: &Spolocenstvo, user: Option<&User>) -> bool {
    user.is_some_and(|u| s.clenovia.iter().any(|c| c.id == Some(u.id)))
}
pub fn spravuje(s: &Spolocenstvo, user: Option<&User>) -> bool {
    user.is_some_and(|u| u.admin || s.clenovia.iter().any(|c| c.id == Some(u.id) && c.spravca))
}
/// A place is set up by whoever made it, by the admins, and by the communities that have a songbook there.
pub fn upravi_miesto(m: &Miesto, user: Option<&User>) -> bool {
    let Some(u) = user else { return false };
    if u.admin || m.vytvoril == u.id {
        return true;
    }
    let s = read();
    s.spevniky.values().any(|z| z.miesto == Some(m.id) && s.spolocenstva.iter().any(|x| x.id == z.spolocenstvo && je_clen(x, user)))
}
/// A songbook is changed by its owner, the admins, and every member of the community it belongs to.
pub fn upravi_spevnik(user: Option<&User>, owner: Option<i64>, spevnik: i64) -> bool {
    if auth::can_edit(user, owner) {
        return true;
    }
    let s = read();
    s.spevniky.get(&spevnik).is_some_and(|z| s.spolocenstva.iter().any(|x| x.id == z.spolocenstvo && je_clen(x, user)))
}
/// Taking a songbook off is for its owner, the admins and whoever runs its community.
pub fn odstrani_spevnik(user: Option<&User>, owner: Option<i64>, spevnik: i64) -> bool {
    if auth::can_edit(user, owner) {
        return true;
    }
    let s = read();
    s.spevniky.get(&spevnik).is_some_and(|z| s.spolocenstva.iter().any(|x| x.id == z.spolocenstvo && spravuje(x, user)))
}

// ---- reading ----

pub fn spolocenstvo(id: i64) -> Option<Spolocenstvo> {
    read().spolocenstva.into_iter().find(|x| x.id == id)
}
pub fn miesto(id: i64) -> Option<Miesto> {
    read().miesta.into_iter().find(|m| m.id == id)
}
pub fn miesto_platna(kod: &str) -> Option<Miesto> {
    read().miesta.into_iter().find(|m| m.platno.as_deref() == Some(kod))
}
pub fn podla_pozvanky(kod: &str) -> Option<Spolocenstvo> {
    if kod.is_empty() {
        return None;
    }
    read().spolocenstva.into_iter().find(|x| x.pozvanka == kod)
}

/// The songbooks on the site among these ids, with their name and the time of their last change.
fn na_stranke(ids: &[i64]) -> HashMap<i64, (String, Option<String>)> {
    if ids.is_empty() {
        return HashMap::new();
    }
    db::all(&format!("SELECT id, name, modified FROM songbooks WHERE public = 1 AND id IN ({})", db::list(ids)), [], |r| {
        Ok((r.get::<_, i64>(0)?, (r.get::<_, String>(1)?, r.get::<_, Option<String>>(2)?)))
    })
    .into_iter()
    .collect()
}

/// Every community and place for the overview; `moje` says the person is a member.
pub fn prehlad(user: Option<&User>) -> Value {
    let s = read();
    let su = na_stranke(&s.spevniky.keys().copied().collect::<Vec<_>>());
    let zaradene: Vec<&Zaradeny> = s.spevniky.iter().filter(|(id, _)| su.contains_key(id)).map(|(_, z)| z).collect();
    let mut sp: Vec<(&Spolocenstvo, bool)> = s.spolocenstva.iter().map(|x| (x, je_clen(x, user))).collect();
    sp.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| js::compare_numeric(&a.0.meno, &b.0.meno)));
    let mut miesta: Vec<&Miesto> = s.miesta.iter().collect();
    miesta.sort_by(|a, b| js::compare_numeric(&a.meno, &b.meno));
    json!({
        "spolocenstva": sp.iter().map(|(x, moje)| json!({
            "id": x.id, "meno": x.meno, "popis": x.popis, "ludi": x.clenovia.len(),
            "spevnikov": zaradene.iter().filter(|z| z.spolocenstvo == x.id).count(), "moje": moje
        })).collect::<Vec<_>>(),
        "miesta": miesta.iter().map(|m| json!({
            "id": m.id, "meno": m.meno, "druh": m.druh, "adresa": m.adresa,
            "spevnikov": zaradene.iter().filter(|z| z.miesto == Some(m.id)).count()
        })).collect::<Vec<_>>(),
    })
}

/// The songbooks that satisfy `kde`, each with the other side of its place, newest change first.
fn spevniky_kde(kde: impl Fn(&Zaradeny) -> bool) -> Value {
    let s = read();
    let l: Vec<(i64, Zaradeny)> = s.spevniky.iter().filter(|(_, z)| kde(z)).map(|(id, z)| (*id, *z)).collect();
    let su = na_stranke(&l.iter().map(|x| x.0).collect::<Vec<_>>());
    let mut out: Vec<(i64, String, Option<String>, Value)> = l
        .iter()
        .filter_map(|(id, z)| su.get(id).map(|(name, modified)| (*id, name.clone(), modified.clone(), kam_z(&s, Some(z)))))
        .collect();
    out.sort_by(|a, b| js::compare(b.2.as_deref().unwrap_or("null"), a.2.as_deref().unwrap_or("null")).then(b.0.cmp(&a.0)));
    Value::Array(out.into_iter().map(|(id, name, modified, kam)| json!({ "id": id, "name": name, "modified": modified, "kam": kam })).collect())
}
pub fn spevniky_miesta(miesto: i64) -> Value {
    spevniky_kde(|z| z.miesto == Some(miesto))
}
pub fn spevniky_spolocenstva(spolocenstvo: i64) -> Value {
    spevniky_kde(|z| z.spolocenstvo == spolocenstvo)
}

/// Whose and where a songbook is, `null` without a community.
fn kam_z(s: &Data, z: Option<&Zaradeny>) -> Value {
    let Some(sp) = z.and_then(|z| s.spolocenstva.iter().find(|x| x.id == z.spolocenstvo)) else { return Value::Null };
    let m = z.and_then(|z| z.miesto).and_then(|id| s.miesta.iter().find(|m| m.id == id));
    json!({ "spolocenstvo": { "id": sp.id, "meno": sp.meno }, "miesto": m.map_or(Value::Null, |m| json!({ "id": m.id, "meno": m.meno })) })
}
/// `kamPatri`: null for a songbook nobody placed yet
pub fn kam_patri(spevnik: i64) -> Value {
    let s = read();
    kam_z(&s, s.spevniky.get(&spevnik))
}
/// The same for a whole list, with one read of the file.
pub fn kam_patria(ids: &[i64]) -> BTreeMap<i64, Value> {
    let s = read();
    ids.iter().map(|&id| (id, kam_z(&s, s.spevniky.get(&id)))).collect()
}
/// Ids of the songbooks the plátno of a place may be loaded with.
pub fn spevniky_platna(miesto: i64) -> Vec<i64> {
    let s = read();
    let kto: HashSet<i64> = s.spevniky.values().filter(|z| z.miesto == Some(miesto)).map(|z| z.spolocenstvo).collect();
    s.spevniky
        .iter()
        .filter(|(_, z)| z.miesto == Some(miesto))
        .chain(s.spevniky.iter().filter(|(_, z)| z.miesto.is_none() && kto.contains(&z.spolocenstvo)))
        .map(|(id, _)| *id)
        .collect()
}

/// What KdeAKto offers: the person's communities (an admin's are all) and every place.
pub fn vyber(user: &User, spevnik: Option<i64>) -> Value {
    let s = read();
    let z = spevnik.filter(|&id| id != 0).and_then(|id| s.spevniky.get(&id));
    let mut moje: Vec<&Spolocenstvo> =
        s.spolocenstva.iter().filter(|x| je_clen(x, Some(user)) || (user.admin && z.map(|z| z.spolocenstvo) == Some(x.id))).collect();
    moje.sort_by(|a, b| js::compare_numeric(&a.meno, &b.meno));
    let mut miesta: Vec<&Miesto> = s.miesta.iter().collect();
    miesta.sort_by(|a, b| js::compare_numeric(&a.meno, &b.meno));
    json!({
        "spolocenstva": moje.iter().map(|x| json!({ "id": x.id, "meno": x.meno })).collect::<Vec<_>>(),
        "miesta": miesta.iter().map(|m| json!({ "id": m.id, "meno": m.meno, "druh": m.druh })).collect::<Vec<_>>(),
        "spolocenstvo": z.map_or(Value::Null, |z| json!(z.spolocenstvo)),
        "miesto": z.and_then(|z| z.miesto).map_or(Value::Null, |m| json!(m)),
    })
}

/// A member of a community as the page shows them: `i` is the place in the list.
#[derive(Serialize)]
pub struct Clovek {
    pub i: usize,
    pub id: Option<i64>,
    pub spravca: bool,
    pub meno: String,
}
/// The people of a community by name, the ones who run it first.
pub fn ludia(s: &Spolocenstvo) -> Vec<Clovek> {
    let ids: Vec<i64> = s.clenovia.iter().filter_map(|c| c.id).collect();
    let mena: HashMap<i64, (String, Option<String>)> = if ids.is_empty() {
        HashMap::new()
    } else {
        db::all(&format!("SELECT id, username, name FROM users WHERE id IN ({})", db::list(&ids)), [], |r| {
            Ok((r.get::<_, i64>(0)?, (r.get::<_, String>(1)?, r.get::<_, Option<String>>(2)?)))
        })
        .into_iter()
        .collect()
    };
    let mut out: Vec<Clovek> = s
        .clenovia
        .iter()
        .enumerate()
        .map(|(i, c)| Clovek {
            i,
            id: c.id,
            spravca: c.spravca,
            meno: match c.id {
                Some(id) => mena
                    .get(&id)
                    .and_then(|(username, name)| [name.as_deref().unwrap_or(""), username.as_str()].into_iter().find(|x| !x.is_empty()))
                    .unwrap_or("zmazaný účet")
                    .to_string(),
                None => c.meno.clone().unwrap_or_default(),
            },
        })
        .collect();
    out.sort_by(|a, b| b.spravca.cmp(&a.spravca).then_with(|| js::compare_numeric(&a.meno, &b.meno)));
    out
}

// ---- changing ----

fn pridaj_spolocenstvo(s: &mut Data, user: &User, meno: &str, popis: &str) -> Result<i64, String> {
    if meno.is_empty() {
        return Err("Spoločenstvo potrebuje meno.".into());
    }
    if s.spolocenstva.iter().any(|x| rovnake(&x.meno, meno)) {
        return Err(format!("Spoločenstvo {meno} už je. Vyber ho zo zoznamu, alebo si vypýtaj pozvánku."));
    }
    let id = dalsie(s.spolocenstva.iter().map(|x| x.id));
    s.spolocenstva.push(Spolocenstvo {
        id,
        meno: meno.into(),
        popis: popis.into(),
        clenovia: vec![Clen { id: Some(user.id), meno: None, spravca: true }],
        pozvanka: novy_kod(),
        vytvoril: user.id,
        kedy: now(),
    });
    Ok(id)
}
fn pridaj_miesto(s: &mut Data, user: &User, meno: &str, druh: &str, adresa: &str) -> Result<i64, String> {
    if meno.is_empty() {
        return Err("Miesto potrebuje meno.".into());
    }
    if s.miesta.iter().any(|x| rovnake(&x.meno, meno)) {
        return Err(format!("Miesto {meno} už je, vyber ho zo zoznamu."));
    }
    let id = dalsie(s.miesta.iter().map(|x| x.id));
    let druh = if je_druh(druh) { druh } else { "kostol" };
    s.miesta.push(Miesto { id, meno: meno.into(), druh: druh.into(), adresa: adresa.into(), platno: None, vytvoril: user.id, kedy: now() });
    Ok(id)
}
/// A new community run by whoever makes it; its id, or a sentence saying why not.
pub fn zaloz_spolocenstvo(user: &User, meno: &str, popis: &str) -> Result<i64, String> {
    zmen(|s| pridaj_spolocenstvo(s, user, &veta(meno, 80), &veta(popis, 300)))
}
pub fn zaloz_miesto(user: &User, meno: &str, druh: &str, adresa: &str) -> Result<i64, String> {
    zmen(|s| pridaj_miesto(s, user, &veta(meno, 80), druh, &veta(adresa, 160)))
}

/// A change of one community by someone who may make it (`smie`); `f` gets the file and the community's place in it.
fn v_spolocenstve(
    id: i64,
    user: &User,
    smie: fn(&Spolocenstvo, Option<&User>) -> bool,
    f: impl FnOnce(&mut Data, usize) -> Result<(), String>,
) -> Result<(), String> {
    zmen(|s| {
        let i = s.spolocenstva.iter().position(|y| y.id == id).ok_or("Také spoločenstvo nemáme.")?;
        if !smie(&s.spolocenstva[i], Some(user)) {
            return Err(NIE.into());
        }
        f(s, i)
    })
}
fn bez_spravcu(x: &Spolocenstvo) -> Result<(), String> {
    if x.clenovia.iter().any(|c| c.spravca) {
        Ok(())
    } else {
        Err("Spoločenstvo potrebuje aspoň jedného správcu s účtom. Najprv ho odovzdaj inému.".into())
    }
}

pub fn uprav_spolocenstvo(id: i64, user: &User, meno: &str, popis: &str) -> Result<(), String> {
    v_spolocenstve(id, user, spravuje, |s, i| {
        let m = veta(meno, 80);
        if m.is_empty() {
            return Err("Spoločenstvo potrebuje meno.".into());
        }
        if s.spolocenstva.iter().enumerate().any(|(j, y)| j != i && rovnake(&y.meno, &m)) {
            return Err(format!("Spoločenstvo {m} už je."));
        }
        let x = &mut s.spolocenstva[i];
        x.popis = veta(popis, 300);
        x.meno = m;
        Ok(())
    })
}
/// Adds someone by the name of their account, or just by name when they have none.
pub fn pridaj_clena(id: i64, user: &User, koho: &str) -> Result<(), String> {
    v_spolocenstve(id, user, spravuje, |s, i| {
        let meno = veta(koho, 80);
        if meno.is_empty() {
            return Err("Napíš meno.".into());
        }
        let ucet: Option<i64> = db::one("SELECT id FROM users WHERE username = ? COLLATE NOCASE", [&meno], |r| r.get(0));
        let x = &s.spolocenstva[i];
        let v_zozname = match ucet {
            Some(u) => x.clenovia.iter().any(|c| c.id == Some(u)),
            None => x.clenovia.iter().any(|c| c.meno.as_deref().is_some_and(|m| rovnake(m, &meno))),
        };
        if v_zozname {
            return Err(format!("{meno} v spoločenstve už je."));
        }
        if x.clenovia.len() >= 300 {
            return Err("Spoločenstvo má najviac 300 ľudí.".into());
        }
        let clen = match ucet {
            Some(id) => Clen { id: Some(id), meno: None, spravca: false },
            None => Clen { id: None, meno: Some(meno), spravca: false },
        };
        s.spolocenstva[i].clenovia.push(clen);
        Ok(())
    })
}
/// `kto` is the place in the list together with the name shown there, so two people changing it at once never hit another row.
pub fn odober_clena(id: i64, user: &User, kto: f64, meno: &str) -> Result<(), String> {
    v_spolocenstve(id, user, spravuje, |s, i| {
        let c = ludia(&s.spolocenstva[i])
            .into_iter()
            .find(|c| c.i as f64 == kto)
            .filter(|c| c.meno == meno)
            .ok_or("Zoznam sa medzitým zmenil, skús to znova.")?;
        s.spolocenstva[i].clenovia.remove(c.i);
        bez_spravcu(&s.spolocenstva[i])
    })
}
pub fn nastav_spravcu(id: i64, user: &User, kto: f64, meno: &str, spravca: bool) -> Result<(), String> {
    v_spolocenstve(id, user, spravuje, |s, i| {
        let c = ludia(&s.spolocenstva[i])
            .into_iter()
            .find(|c| c.i as f64 == kto)
            .filter(|c| c.meno == meno)
            .ok_or("Zoznam sa medzitým zmenil, skús to znova.")?;
        if c.id.is_none() {
            return Err(format!("{meno} nemá účet, spravovať nemôže. Pošli pozvánku."));
        }
        s.spolocenstva[i].clenovia[c.i].spravca = spravca;
        bez_spravcu(&s.spolocenstva[i])
    })
}
pub fn odist(id: i64, user: &User) -> Result<(), String> {
    v_spolocenstve(id, user, je_clen, |s, i| {
        s.spolocenstva[i].clenovia.retain(|c| c.id != Some(user.id));
        bez_spravcu(&s.spolocenstva[i])
    })
}
pub fn nova_pozvanka(id: i64, user: &User) -> Result<(), String> {
    v_spolocenstve(id, user, spravuje, |s, i| {
        s.spolocenstva[i].pozvanka = novy_kod();
        Ok(())
    })
}
/// Joins by the invitation's link; the id of the community, null when the link is no longer good.
pub fn prijmi_pozvanku(kod: &str, user: &User) -> Option<i64> {
    let s = podla_pozvanky(kod)?;
    if !je_clen(&s, Some(user)) {
        zapis(|d| {
            if let Some(x) = d.spolocenstva.iter_mut().find(|y| y.id == s.id) {
                x.clenovia.push(Clen { id: Some(user.id), meno: None, spravca: false });
            }
        });
    }
    Some(s.id)
}
/// Takes a community away; its songbooks stay with whoever made them, without a community.
pub fn zrus_spolocenstvo(id: i64, user: &User) -> Result<(), String> {
    v_spolocenstve(id, user, spravuje, |s, i| {
        s.spolocenstva.remove(i);
        s.spevniky.retain(|_, z| z.spolocenstvo != id);
        Ok(())
    })
}

/// A change of one place by someone who may set it up.
pub fn uprav_miesto(id: i64, user: &User, meno: &str, druh: &str, adresa: &str) -> Result<(), String> {
    zmen(|s| {
        let i = s.miesta.iter().position(|y| y.id == id).ok_or("Také miesto nemáme.")?;
        let m = veta(meno, 80);
        if !upravi_miesto(&s.miesta[i], Some(user)) {
            return Err("Miesto nastavuje ten, kto ho založil, alebo spoločenstvo, ktoré tam spieva.".into());
        }
        if m.is_empty() {
            return Err("Miesto potrebuje meno.".into());
        }
        if s.miesta.iter().enumerate().any(|(j, y)| j != i && rovnake(&y.meno, &m)) {
            return Err(format!("Miesto {m} už je."));
        }
        let x = &mut s.miesta[i];
        if je_druh(druh) {
            x.druh = druh.into();
        }
        x.meno = m;
        x.adresa = veta(adresa, 160);
        Ok(())
    })
}
/// Takes a place away; its songbooks become portable. Only whoever made it, or an admin.
pub fn zrus_miesto(id: i64, user: &User) -> Result<(), String> {
    zmen(|s| {
        let i = s.miesta.iter().position(|y| y.id == id).ok_or("Také miesto nemáme.")?;
        if !user.admin && s.miesta[i].vytvoril != user.id {
            return Err("Miesto zruší len ten, kto ho založil, alebo správca Partsheetu.".into());
        }
        s.miesta.remove(i);
        for z in s.spevniky.values_mut() {
            if z.miesto == Some(id) {
                z.miesto = None;
            }
        }
        Ok(())
    })
}
pub fn nastav_platno(miesto: i64, kod: &str) {
    zapis(|s| {
        if let Some(x) = s.miesta.iter_mut().find(|y| y.id == miesto) {
            x.platno = Some(kod.into());
        }
    })
}

// ---- where a songbook goes, as the editors send it ----

/// A community or a place: one that is there already, or one to be made (`druh` only for a place).
pub enum Kde {
    Id(i64),
    Nove { meno: String, druh: String },
}
pub struct KamPoslane {
    pub spolocenstvo: Option<Kde>,
    pub miesto: Option<Kde>,
}

/// `vtext(v)`: `String(v ?? '')`
fn vtext(v: &Value) -> String {
    if v.is_null() { String::new() } else { js::text_of(v) }
}

/// The hidden field of KdeAKto.svelte, checked; a sentence saying what is missing otherwise. A new songbook needs a
/// community (`stary` is an old one that may stay without); without a place it is portable.
pub fn clean_kam(form: &Form, user: &User, spevnik: Option<i64>) -> Result<KamPoslane, String> {
    const ZLE: &str = "Spoločenstvo a miesto neprišli celé, skús uložiť znova.";
    let s = read();
    let bolo = spevnik.filter(|&id| id != 0).and_then(|id| s.spevniky.get(&id));
    let text = if form.has("kam") { form.text("kam") } else { "{}" };
    let raw = js::parse(text).ok_or_else(|| ZLE.to_string())?;
    // a sentence `{ meno }` of a new one, else nothing
    let nove = |v: Option<&Value>| -> String {
        match v {
            Some(Value::Object(m)) if m.contains_key("meno") => veta(&vtext(&m["meno"]), 80),
            _ => String::new(),
        }
    };

    let sp = match raw.get("spolocenstvo") {
        Some(v) if v.is_number() => {
            let x = s.spolocenstva.iter().find(|y| v.as_f64() == Some(y.id as f64)).ok_or("Také spoločenstvo už nemáme, vyber iné.")?;
            if !je_clen(x, Some(user)) && !user.admin && bolo.map(|z| z.spolocenstvo) != Some(x.id) {
                return Err(format!("V spoločenstve {} nie si. Vypýtaj si pozvánku.", x.meno));
            }
            Some(Kde::Id(x.id))
        }
        other => {
            let meno = nove(other);
            if meno.is_empty() {
                None
            } else {
                if s.spolocenstva.iter().any(|x| rovnake(&x.meno, &meno)) {
                    return Err(format!("Spoločenstvo {meno} už je. Vyber ho zo zoznamu, alebo si vypýtaj pozvánku."));
                }
                Some(Kde::Nove { meno, druh: String::new() })
            }
        }
    };
    let Some(sp) = sp else {
        return if spevnik.is_some_and(|id| id != 0) && bolo.is_none() {
            Ok(KamPoslane { spolocenstvo: None, miesto: None })
        } else {
            Err("Vyber spoločenstvo, alebo napíš meno nového.".into())
        };
    };

    let miesto = match raw.get("miesto") {
        Some(v) if v.is_number() => {
            let x = s.miesta.iter().find(|y| v.as_f64() == Some(y.id as f64)).ok_or("Také miesto už nemáme, vyber iné.")?;
            Some(Kde::Id(x.id))
        }
        Some(v) if v.is_object() || v.is_array() => {
            let meno = nove(Some(v));
            if meno.is_empty() {
                return Err("Napíš meno nového miesta, alebo vyber Bez miesta.".into());
            }
            if s.miesta.iter().any(|x| rovnake(&x.meno, &meno)) {
                return Err(format!("Miesto {meno} už je, vyber ho zo zoznamu."));
            }
            Some(Kde::Nove { meno, druh: v.get("druh").and_then(Value::as_str).unwrap_or("").to_string() })
        }
        _ => None,
    };
    Ok(KamPoslane { spolocenstvo: Some(sp), miesto })
}

/// Puts a saved songbook where cleanKam said, making the new community and place on the way.
pub fn uloz_kam(user: &User, kam: &KamPoslane, spevnik: i64) {
    zapis(|s| {
        let Some(sp) = &kam.spolocenstvo else {
            s.spevniky.remove(&spevnik);
            return;
        };
        let sp = match sp {
            Kde::Id(id) => Ok(*id),
            Kde::Nove { meno, .. } => pridaj_spolocenstvo(s, user, meno, ""),
        };
        let m = match &kam.miesto {
            None => Ok(None),
            Some(Kde::Id(id)) => Ok(Some(*id)),
            Some(Kde::Nove { meno, druh }) => pridaj_miesto(s, user, meno, druh, "").map(Some),
        };
        // cleanKam looked a moment ago: a name taken since then leaves the songbook where it was
        if let (Ok(sp), Ok(m)) = (sp, m) {
            s.spevniky.insert(spevnik, Zaradeny { spolocenstvo: sp, miesto: m });
        }
    })
}

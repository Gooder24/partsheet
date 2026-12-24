//! A programme (a Mass, an adoration, an evening or morning of worship) is a songbook whose chapters are its places. What
//! a songbook cannot hold, its day, prayers, hymn numbers and silence, is in data/programy.json next to the database,
//! { "<songbook id>": Ulozeny }, which the sync never touches. An entry counts only while its songbook is on the site.
use std::collections::BTreeMap;
use std::rc::Rc;

use serde::{Deserialize, Serialize};

use crate::subor::Subor;
use crate::{db, js};

const FILE: Subor = Subor { name: "programy.json", empty: "{}" };

/// A line of a saved programme. Titles of songs and keys are read from the database when it is shown.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Ulozena {
    pub miesto: String,
    pub nazov: String,
    /// minutes; a whole number, or a half
    pub min: f64,
    /// piesen, jks, modlitba, text, ticho, prazdne
    pub druh: String,
    /// a song's id, a hymn's number with a minus
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub modlitba: Option<String>,
    pub t: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub a: Option<String>,
}
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Ulozeny {
    /// omsa, adoracia, vecerne, ranne
    pub typ: String,
    /// "2026-12-20", an evening Mass with texts of its own "2026-12-24v"
    pub den: String,
    /// mladeznicke, liturgicke
    pub druh: String,
    pub dlzka: f64,
    pub tema: String,
    /// the name a person gave it, "" while it has the one of its day
    pub meno: String,
    pub polozky: Vec<Ulozena>,
}

/// Every programme on the site by the id of its songbook.
pub fn programy() -> BTreeMap<i64, Rc<Ulozeny>> {
    let ulozene = FILE.look(|v| {
        v.as_object().into_iter().flatten().filter_map(|(id, p)| Some((js::integer(id)?, Rc::new(serde_json::from_value::<Ulozeny>(p.clone()).unwrap_or_else(|e| panic!("programy.json {id}: {e}")))))).collect::<BTreeMap<_, _>>()
    });
    if ulozene.is_empty() {
        return BTreeMap::new();
    }
    let ids: Vec<i64> = ulozene.keys().copied().collect();
    db::all(&format!("SELECT id FROM songbooks WHERE public = 1 AND id IN ({})", db::list(&ids)), [], |r| r.get::<_, i64>(0)).into_iter().map(|id| (id, ulozene[&id].clone())).collect()
}
pub fn zapis_program(id: i64, p: &Ulozeny) {
    let mut all = FILE.read();
    all.as_object_mut().expect("programy.json").insert(id.to_string(), js::value(p));
    FILE.write(&all);
}

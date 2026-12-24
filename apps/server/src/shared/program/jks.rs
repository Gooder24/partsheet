//! lib/program/jks.json: the hymns of the Jednotný katolícky spevník by their number.
use std::collections::HashMap;

use serde::Deserialize;

use crate::js;

#[derive(Deserialize)]
struct Jks {
    n: i64,
    t: String,
}

thread_local! {
    static JKS: &'static HashMap<i64, String> = Box::leak(Box::new(
        serde_json::from_str::<Vec<Jks>>(include_str!("../../../../web/src/lib/program/jks.json")).expect("jks.json").into_iter().map(|j| (j.n, j.t)).collect(),
    ));
}

/// The title of a hymn by its number. A number listed twice has the title of its later line, as the Map of the TypeScript.
pub fn nazov(n: f64) -> Option<&'static str> {
    let n = js::whole(n)?;
    JKS.with(|j| j.get(&n).map(String::as_str))
}

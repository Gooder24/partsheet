//! The key each song is played in within a songbook: { "<songbook id>": { "<song id>": "G" } } in
//! data/songbook-keys.json next to the database, which the sync never touches.
use std::collections::BTreeMap;
use std::rc::Rc;

use serde_json::json;

use crate::js;
use crate::subor::Subor;

const FILE: Subor = Subor { name: "songbook-keys.json", empty: "{}" };

/// Song id → key for one songbook.
pub fn songbook_keys(book: i64) -> Rc<BTreeMap<i64, String>> {
    let all = FILE.look(|v| {
        v.as_object().into_iter().flatten().filter_map(|(id, keys)| {
            let keys = keys.as_object()?.iter().filter_map(|(s, k)| Some((s.parse().ok()?, js::text_of(k)))).collect::<BTreeMap<i64, String>>();
            Some((id.parse::<i64>().ok()?, Rc::new(keys)))
        }).collect::<BTreeMap<_, _>>()
    });
    all.get(&book).cloned().unwrap_or_default()
}
/// Saves the key a song is played in within a songbook; None takes it away.
pub fn save_songbook_key(book: i64, song: i64, key: Option<&str>) {
    let mut all = FILE.read();
    let o = all.as_object_mut().expect("songbook-keys.json");
    let keys = o.entry(book.to_string()).or_insert(json!({})).as_object_mut().expect("songbook-keys.json");
    match key.filter(|k| !k.is_empty()) {
        Some(k) => _ = keys.insert(song.to_string(), json!(k)),
        None => _ = keys.shift_remove(&song.to_string()),
    }
    if keys.is_empty() {
        o.shift_remove(&book.to_string());
    }
    FILE.write(&all);
}
/// Saves the keys of a whole songbook at once; the ones it had before go.
pub fn replace_songbook_keys(book: i64, keys: &[(i64, String)]) {
    let mut all = FILE.read();
    let o = all.as_object_mut().expect("songbook-keys.json");
    if keys.is_empty() {
        if o.shift_remove(&book.to_string()).is_none() {
            return;
        }
    } else {
        o.insert(book.to_string(), keys.iter().map(|(id, k)| (id.to_string(), json!(k))).collect());
    }
    FILE.write(&all);
}

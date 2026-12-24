//! The notes of a song for Noty, as one ABC tune in the key the song sounds in: { "<song id>": Notes } in
//! data/song-notes.json next to the database. The sync rebuilds the database but never touches this file.
use std::collections::BTreeMap;
use std::rc::Rc;

use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::subor::{Subor, now};
use crate::{db, js, re};

const FILE: Subor = Subor { name: "song-notes.json", empty: "{}" };

#[derive(Serialize, Deserialize, Clone)]
pub struct Notes {
    pub abc: String,
    pub by: String,
    pub at: String,
    pub source: String,
}
#[derive(Default)]
struct All {
    notes: BTreeMap<i64, Notes>,
    tempos: Rc<BTreeMap<i64, i64>>,
}
fn all() -> Rc<All> {
    FILE.look(|v| {
        let notes: BTreeMap<i64, Notes> = v.as_object().into_iter().flatten().filter_map(|(id, n)| Some((id.parse().ok()?, serde_json::from_value(n.clone()).ok()?))).collect();
        let tempos = notes.iter().filter_map(|(id, n)| Some((*id, tempo_of(&n.abc)?))).collect();
        All { notes, tempos: Rc::new(tempos) }
    })
}

pub fn notes_of(song: i64) -> Option<Notes> {
    all().notes.get(&song).cloned()
}
/// Each song whose notes give a tempo, with its beats a minute: what the library's Tempo filter sorts by.
pub fn tempos() -> Rc<BTreeMap<i64, i64>> {
    all().tempos.clone()
}
/// The tempo in beats a minute from Q: ("1/4=144" or "144"); 0 is none.
fn tempo_of(abc: &str) -> Option<i64> {
    re!(r"^Q:\s*(?:\d+\/\d+\s*=\s*)?(\d+)", "m").find(abc).and_then(|m| m.get(1).parse().ok()).filter(|t| *t != 0)
}
/// An ABC tune Noty can keep: a header with K: and at least one note, of a size a song has.
pub fn clean_abc(text: &str) -> Option<String> {
    let abc = text.replace("\r\n", "\n").replace('\r', "\n").split('\n').map(js::trim_end).collect::<Vec<_>>().join("\n");
    let abc = js::trim(&abc);
    if js::len16(abc) > 50_000 {
        return None;
    }
    let body = &abc[re!(r"^K:", "m").find(abc)?.start()..];
    let body = re!("\"[^\"]*\"", "g").sub(body.split_once('\n').map_or("", |b| b.1), "");
    body.contains(|c| matches!(c, 'A'..='G' | 'a'..='g')).then(|| format!("{abc}\n"))
}
/// Saves the notes of a song; None takes them away.
pub fn save_notes(song: i64, abc: Option<&str>, by: &str, source: &str) {
    let mut all = FILE.read();
    let o = all.as_object_mut().expect("song-notes.json");
    match abc {
        Some(abc) => _ = o.insert(song.to_string(), json!({ "abc": abc, "by": by, "at": now(), "source": source })),
        None => _ = o.shift_remove(&song.to_string()),
    }
    FILE.write(&all);
}
/// The instruments a person picked in Môj part, as the database names them ("Violin").
pub fn my_instruments(user: Option<i64>) -> Vec<String> {
    let text = user.and_then(|u| db::one("SELECT instruments FROM user_settings WHERE user_id = ?", [u], |r| r.get::<_, Option<String>>(0))).flatten().unwrap_or_default();
    text.split(',').map(js::trim).filter(|s| !s.is_empty()).map(str::to_string).collect()
}

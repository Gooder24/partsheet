//! Reference versions of a song imported from a trusted book (e.g. Godzone spevník): { "<song id>": BookSource[] } in
//! data/song-sources.json next to the database, so Karchi's edited version stays first and the book's stays attached.
use serde_json::{Value, json};

use crate::js;
use crate::subor::{Subor, now};

const FILE: Subor = Subor { name: "song-sources.json", empty: "{}" };

/// `[{ source, title, artist, capo, content, by, at }]`, as the file has them
pub fn sources_of(song: i64) -> Value {
    FILE.look(|v| v).get(song.to_string()).cloned().unwrap_or(json!([]))
}
pub struct Source<'a> {
    pub source: &'a str,
    pub title: &'a str,
    pub artist: Option<&'a str>,
    pub capo: i64,
    pub content: &'a str,
    pub by: &'a str,
}
/// Attaches or updates a book source version on a song (one a source name).
pub fn save_source(song: i64, s: &Source) {
    let mut all = FILE.read();
    let list = all.as_object_mut().expect("song-sources.json").entry(song.to_string()).or_insert(json!([]));
    let saved = json!({ "source": s.source, "title": s.title, "artist": s.artist, "capo": s.capo, "content": s.content, "by": s.by, "at": now() });
    let list = list.as_array_mut().expect("song-sources.json");
    match list.iter().position(|x| js::text_of(&x["source"]).to_lowercase() == s.source.to_lowercase()) {
        Some(i) => list[i] = saved,
        None => list.push(saved),
    }
    FILE.write(&all);
}

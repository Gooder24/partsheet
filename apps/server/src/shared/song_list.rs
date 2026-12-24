//! lib/songList.ts: the list a song was opened from (its songbook, or the library), and the songs before and after a song in it.
use serde::Serialize;
use std::collections::HashSet;

use crate::js;

/// key: in a songbook, the key the song is played in there (null when it has none; absent in the library's list)
#[derive(Serialize, Clone, Debug)]
pub struct ListedSong {
    pub id: i64,
    pub title: String,
    pub artist: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub key: Option<Option<String>>,
}

#[derive(Serialize, Clone)]
pub struct BookRef {
    pub id: i64,
    pub editable: bool,
}

/// q: the search words, search: the whole query of the list's address, so Späť goes back to the same list; a list from
/// outside the library (a songbook) brings its own title and the address Späť goes to
#[derive(Serialize, Clone)]
pub struct SongList {
    pub q: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub search: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub back: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub book: Option<BookRef>,
    pub songs: Vec<ListedSong>,
}

#[derive(Serialize)]
pub struct Neighbours {
    pub index: usize,
    pub total: usize,
    pub q: String,
    pub search: String,
    pub prev: Option<ListedSong>,
    pub next: Option<ListedSong>,
}

/// The songs without repeats, each where it first appears.
pub fn unique<T>(items: Vec<T>, id: impl Fn(&T) -> i64) -> Vec<T> {
    let mut seen = HashSet::new();
    items.into_iter().filter(|x| seen.insert(id(x))).collect()
}

/// The list a songbook's songs are walked in: its order, each song once, with the songbook's keys.
pub fn book_list(id: i64, name: &str, editable: bool, songs: Vec<ListedSong>) -> SongList {
    SongList {
        q: String::new(),
        search: None,
        title: Some(name.into()),
        back: Some(format!("/manager/{id}")),
        book: Some(BookRef { id, editable }),
        songs: unique(songs, |s| s.id),
    }
}

pub fn neighbours(list: Option<&SongList>, id: i64) -> Option<Neighbours> {
    let list = list?;
    let i = list.songs.iter().position(|s| s.id == id)?;
    Some(Neighbours {
        index: i,
        total: list.songs.len(),
        q: list.q.clone(),
        search: list.search.clone().unwrap_or_else(|| if list.q.is_empty() { String::new() } else { format!("?q={}", js::encode_uri_component(&list.q)) }),
        prev: i.checked_sub(1).map(|p| list.songs[p].clone()),
        next: list.songs.get(i + 1).cloned(),
    })
}

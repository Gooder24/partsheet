//! lib/modes.ts and lib/listParts.ts: the modes, and what someone hid on the song cards (the `hide` cookie).

pub fn is_mode(s: &str) -> bool {
    is_song_mode(s) || s == "manager" || s == "zoznam"
}
/// The modes that show songs.
pub fn is_song_mode(s: &str) -> bool {
    matches!(s, "lyrics" | "chords" | "notes")
}

/// The hidden parts from a cookie value; anything unknown is dropped.
pub fn parse_hide(value: Option<&str>) -> Vec<&str> {
    value.unwrap_or("").split(|c| c == ',' || crate::js::is_space(c)).filter(|k| ["artist", "difficulty", "tags", "instruments", "views", "category"].contains(k)).collect()
}

//! lib/zoznam.ts: the catalogue at /zoznam, what a row is, its six states and the XP rules.
use serde::Serialize;

use crate::{js, re};

#[derive(Serialize, Clone, Copy, PartialEq, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Stav {
    Done,
    Review,
    Plan,
    Work,
    Edge,
    None,
}
pub const STAVY: [(Stav, &str, &str); 6] = [
    (Stav::Done, "done", "Hotové"),
    (Stav::Review, "review", "Na kontrolu"),
    (Stav::Plan, "plan", "V pláne"),
    (Stav::Work, "work", "Rozpracované"),
    (Stav::Edge, "edge", "Sporný typ"),
    (Stav::None, "none", "Nespracované"),
];
impl Stav {
    pub fn of(id: &str) -> Option<Stav> {
        STAVY.iter().find(|s| s.1 == id).map(|s| s.0)
    }
    pub fn id(self) -> &'static str {
        STAVY[self as usize].1
    }
    pub fn meno(self) -> &'static str {
        STAVY[self as usize].2
    }
}
/// Where a song is: on Spotify and YouTube, on one of them, in the songbook, missing there.
pub const VYSKYT: [&str; 6] = ["vsetky", "oba", "sp", "yt", "v", "mimo"];
pub const KTO: [&str; 3] = ["vsetky", "volne", "moje"];

/// What an action earns; one action on one song earns it once.
pub struct Xp {
    pub typ: &'static str,
    pub body: i64,
    pub popis: &'static str,
}
pub const OVERENIE: Xp = Xp { typ: "overenie", body: 25, popis: "Pieseň overená s nahrávkou" };
pub const ZARADENIE: Xp = Xp { typ: "zaradenie", body: 20, popis: "Pieseň zo zoznamu je v spevníku" };
pub const ODKAZ: Xp = Xp { typ: "odkaz", body: 10, popis: "Doplnený odkaz" };
pub const SPORNY: Xp = Xp { typ: "sporny", body: 10, popis: "Vyriešený sporný typ" };
pub const POCUVANIE: Xp = Xp { typ: "pocuvanie", body: 5, popis: "Overené počúvaním" };

/// Listening earns XP for this many songs a day, and a verdict counts after this many seconds of listening.
pub const POCUVANI_DENNE: i64 = 10;
pub const POCUVAT_SEKUND: f64 = 30.0;
/// The choir's goal for a week: this many rewarded steps together.
pub const CIEL_TYZDNA: i64 = 25;

/// level n needs 25 × n² XP (docs/DESIGN.md, „Ľudia“)
pub fn xp_levelu(n: i64) -> i64 {
    25 * n * n
}
pub fn level_z(xp: i64) -> i64 {
    (xp.max(0) as f64 / 25.0).sqrt() as i64
}
/// The level a nickname may have its own colour from.
pub const LEVEL_FARBY: i64 = 20;
pub const FARBY_PREZYVOK: [(&str, &str); 8] = [
    ("toner", "#15181C"), ("malina", "#AD2A68"), ("med", "#8A5A00"), ("mach", "#56661A"), ("smrek", "#1E6B47"), ("tyrkys", "#0E6B78"), ("jazero", "#1F57B5"), ("slivka", "#6A3FA5"),
];

/// The id of a YouTube video from any link to it (watch, short, embed, live, YouTube Music).
pub fn yt_id(raw: Option<&str>) -> Option<String> {
    let re = re!(r"^(?:https?:\/\/)?(?:(?:www|m|music)\.)?(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#\s]*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{11})(?![\w-])", "i");
    re.find(js::trim(raw?)).map(|m| m.get(1).to_string())
}
/// The id of a Spotify track from its link (also open.spotify.com/intl-sk/track/…) or spotify:track:….
pub fn spotify_id(raw: &str) -> Option<String> {
    let s = js::trim(raw);
    re!(r"^(?:https?:\/\/)?open\.spotify\.com\/(?:intl-[a-z]+\/)?track\/([A-Za-z0-9]{22})(?![A-Za-z0-9])").find(s)
        .or_else(|| re!(r"^spotify:track:([A-Za-z0-9]{22})$").find(s))
        .map(|m| m.get(1).to_string())
}

/// Text as it is compared and searched: no diacritics, case, punctuation or zero-width characters.
pub fn zjednodus(s: &str) -> String {
    let visible: String = s.chars().filter(|c| !matches!(c, '\u{200b}'..='\u{200f}' | '\u{2060}' | '\u{feff}' | '\u{ad}')).collect();
    js::fold(&visible).split(|c: char| !matches!(c, 'a'..='z' | '0'..='9')).filter(|w| !w.is_empty()).collect::<Vec<_>>().join(" ")
}

// what says how a song was recorded, not which song it is; a remix or a part in brackets stays, it may be another song
const NAHRAVKA: &str = r"(?:live|na[zž]ivo|official|oficialn[ey]|lyrics?|acoustic|akustick[aáy]|audio|video)";
pub fn kluc_nazvu(title: &str) -> String {
    let v_zatvorke = re!(&format!(r"[(\[]\s*(?:{NAHRAVKA}\b[^)\]]*|(?:feat|ft)\.?\s[^)\]]*)[)\]]"), "giu");
    let za_pomlckou = re!(&format!(r"\s[-–]\s*{NAHRAVKA}\b.*$"), "iu");
    zjednodus(&za_pomlckou.replace(&v_zatvorke.sub(title, " "), |_| String::new())).replace(' ', "")
}
/// Everyone named as the artist, each as it is compared: „Piar Music“ and „PiarMusic“ are one, so are „J. Slovák - ESPÉ“ and „ESPE“.
pub fn kluc_interpretov(artist: Option<&str>) -> Vec<String> {
    re!(r"\s*[,;&/]\s*|\s+[-–]\s+|\s+(?:feat|ft)\.?\s+", "i").split(artist.unwrap_or("")).into_iter().map(|a| zjednodus(a).replace(' ', "")).filter(|a| !a.is_empty()).map(|a| match a.as_str() {
        "lch" => "lamacskechvaly".into(),
        "janazu" => "janazubajova".into(),
        _ => a,
    }).collect()
}

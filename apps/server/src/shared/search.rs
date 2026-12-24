//! lib/search.ts: how the library's words and filters are read; the phone reads them the same way.
use serde::Serialize;

use crate::ev::Ev;
use crate::js;

/// Search ignores case and diacritics, the same way FTS5's unicode61 tokenizer does.
pub use crate::js::fold;

fn is_word(c: char) -> bool {
    js::is_letter(c) || js::is_number(c)
}
pub fn terms_of(q: &str) -> Vec<String> {
    fold(q).split(|c| !is_word(c)).filter(|w| !w.is_empty()).map(str::to_string).collect()
}

#[derive(Serialize, Clone)]
pub struct Segment {
    pub t: String,
    pub hit: bool,
}
/// The first lyrics line that holds every term, split into plain and matched words.
pub fn matched_line(lyrics: &str, terms: &[String]) -> Option<Vec<Segment>> {
    let lines: Vec<(String, String)> = lyrics.split('\n').map(|l| js::trim(&l.replace("®:", "").replace('®', "")).to_string()).filter(|l| !l.is_empty()).map(|l| (fold(&l), l)).collect();
    let line = lines.iter().find(|(f, _)| terms.iter().all(|t| f.contains(t))).or_else(|| lines.iter().find(|(f, _)| terms.iter().any(|t| f.contains(t))))?;
    let hit = |w: &str| {
        let f: String = fold(w).chars().filter(|c| is_word(*c)).collect();
        terms.iter().any(|t| f.starts_with(t.as_str()))
    };
    let mut out: Vec<Segment> = vec![];
    // words and the spaces between them, each a part of its own; the line is trimmed, so it starts and ends with a word
    let mut rest = line.1.as_str();
    while !rest.is_empty() {
        let space = rest.starts_with(js::is_space);
        let end = rest.find(|c| js::is_space(c) != space).unwrap_or(rest.len());
        out.push(Segment { t: rest[..end].into(), hit: !space && hit(&rest[..end]) });
        rest = &rest[end..];
    }
    Some(out)
}

/// What the library is narrowed to besides the search words.
#[derive(Serialize, Clone, Default)]
pub struct Filter {
    pub category: String,
    pub tag: String,
    pub difficulty: String,
    pub instrument: String,
    pub tempo: String,
}
pub fn filter_of(ev: &Ev) -> Filter {
    let q = |n| ev.q(n).unwrap_or_default();
    Filter { category: q("kategoria"), tag: q("tag"), difficulty: q("obtiaznost"), instrument: q("nastroj"), tempo: q("tempo") }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_line_with_the_words() {
        let line = matched_line("® Prvý\nDuch  Svätý ako\nduch", &terms_of("svaty duch")).unwrap();
        assert_eq!(line.iter().map(|s| (s.t.as_str(), s.hit)).collect::<Vec<_>>(), [("Duch", true), ("  ", false), ("Svätý", true), (" ", false), ("ako", false)]);
        assert!(matched_line("nič", &terms_of("x")).is_none());
    }
}

//! Port of lib/slides.ts: the slides of a song, written as text someone fixes by hand, and a first draft of them.
use serde::Serialize;

use crate::js::{self, Re, len16, trim, trim_end};
use crate::re;
use crate::shared::engine::{is_chord_line, is_mark_line};

#[derive(Clone)]
pub struct Section {
    pub label: String,
    pub note: String,
    pub slides: Vec<Vec<String>>,
}
pub struct Parsed {
    pub sections: Vec<Section>,
    pub order: Vec<String>,
    pub problems: Vec<String>,
}
/// One press of Ďalej: a slide of a section, or a section without words. `part` of `of` counts within the section.
#[derive(Serialize)]
pub struct Step {
    pub label: String,
    pub note: String,
    pub lines: Vec<String>,
    pub part: usize,
    pub of: usize,
}

const HEAD: &str = r"^\[([^\]\s:][^\]:]*)\]\s*(.*)$";
const ORDER: &str = r"^poradie\s*:\s*(.*)$";
/// a line this long is still one line on the screen; longer ones break at a comma or, failing that, between words
const SCREEN_LINE: usize = 38;
const SLIDE_LINES: usize = 4;

fn close_slide(sections: &mut [Section], cur: Option<usize>, slide: &mut Vec<String>) {
    if let Some(c) = cur {
        if !slide.is_empty() {
            sections[c].slides.push(std::mem::take(slide));
        }
    }
    slide.clear();
}

pub fn parse_slides(text: &str) -> Parsed {
    let norm = text.replace("\r\n", "\n").replace('\r', "\n");
    let mut sections: Vec<Section> = vec![];
    let mut problems: Vec<String> = vec![];
    let mut order: Option<Vec<String>> = None;
    let mut cur: Option<usize> = None;
    let mut slide: Vec<String> = vec![];
    for raw in norm.split('\n') {
        let line = js::one_line(raw);
        let head = re!(HEAD).find(&line);
        let ord = if head.is_none() { re!(ORDER, "i").find(&line) } else { None };
        if let Some(h) = head {
            close_slide(&mut sections, cur, &mut slide);
            let label = re!(r"\s+").sub(trim(h.get(1)), "_");
            if sections.iter().any(|s| s.label == label) {
                problems.push(format!("Sekcia [{label}] je v zápise dvakrát, platí prvá."));
            }
            cur = Some(sections.len());
            sections.push(Section { label, note: trim(h.get(2)).to_string(), slides: vec![] });
        } else if let Some(o) = ord {
            if order.is_some() {
                problems.push("Poradie je v zápise dvakrát, platí prvé.".into());
            } else {
                order = Some(re!(r"[\s,]+").split(o.get(1)).into_iter().filter(|x| !x.is_empty()).map(String::from).collect());
            }
        } else if line.is_empty() {
            close_slide(&mut sections, cur, &mut slide);
        } else {
            // words before any [label] are the first verse
            if cur.is_none() {
                sections.push(Section { label: "1".into(), note: String::new(), slides: vec![] });
                cur = Some(sections.len() - 1);
            }
            slide.push(line);
        }
    }
    close_slide(&mut sections, cur, &mut slide);
    // the first of two sections with one label is the one that counts
    let mut first: Vec<usize> = vec![];
    for (i, s) in sections.iter().enumerate() {
        if !first.iter().any(|&j| sections[j].label == s.label) {
            first.push(i);
        }
    }
    let has = |label: &str| first.iter().any(|&i| sections[i].label == label);
    let mut out: Vec<String> = vec![];
    let tokens = order.unwrap_or_else(|| sections.iter().map(|s| s.label.clone()).collect());
    for token in tokens {
        // R×2, R*2 and Rx2 repeat a section, unless a section is really called that
        let rep = if has(&token) { None } else { re!(r"^(.+?)[×x*](\d)$", "i").find(&token) };
        let label = rep.as_ref().map_or(token.clone(), |m| m.get(1).to_string());
        if !has(&label) {
            problems.push(format!("Poradie spomína {token}, ale sekcia [{label}] v zápise nie je."));
        } else {
            let n = rep.as_ref().map_or(1, |m| m.get(2).parse::<usize>().unwrap_or(1).max(1));
            out.extend(std::iter::repeat(label).take(n));
        }
    }
    if sections.is_empty() {
        problems.push("V zápise nie je žiadna sekcia.".into());
    }
    let sections = first.iter().map(|&i| sections[i].clone()).collect();
    Parsed { sections, order: out, problems }
}

/// Every press of Ďalej for the song, in the order it is sung.
pub fn steps_of(p: &Parsed) -> Vec<Step> {
    p.order.iter().flat_map(|label| {
        let s = p.sections.iter().find(|s| &s.label == label).expect("a section of the order");
        section_steps(label, s)
    }).collect()
}
fn section_steps(label: &str, s: &Section) -> Vec<Step> {
    if s.slides.is_empty() {
        return vec![Step { label: label.into(), note: s.note.clone(), lines: vec![], part: 1, of: 1 }];
    }
    let of = s.slides.len();
    s.slides.iter().enumerate().map(|(i, lines)| Step { label: label.into(), note: s.note.clone(), lines: lines.clone(), part: i + 1, of }).collect()
}

/// A long line as two or more screen lines, cut where the phrase ends. Cut positions count UTF-16 units, as in JavaScript.
pub fn break_line(line: &str) -> Vec<String> {
    if line.chars().count() <= SCREEN_LINE {
        return vec![line.to_string()];
    }
    let total = len16(line);
    let mid = total as f64 / 2.0;
    // a cut is the byte end of a match, and it must leave more than six units on both sides
    let inside = |b: usize| {
        let i = len16(&line[..b]);
        i > 6 && total - i > 6
    };
    let cuts = |pattern: &Re| -> Vec<usize> { pattern.all(line).map(|m| m.end()).filter(|&b| inside(b)).collect() };
    let mut at = cuts(re!(r"[,;.!?:…–]\s+"));
    // no punctuation to break at: between words, never right after a one-letter word (a, i, k, o, s, u, v, z)
    if at.is_empty() {
        at = cuts(re!(r"\s+")).into_iter().filter(|&b| !re!(r"(^|\s)\S\s+$").test(&line[..b])).collect();
    }
    if at.is_empty() {
        return vec![line.to_string()];
    }
    let dist = |b: usize| (len16(&line[..b]) as f64 - mid).abs();
    let cut = at[1..].iter().fold(at[0], |best, &b| if dist(b) < dist(best) { b } else { best });
    let mut out = break_line(trim(&line[..cut]));
    out.extend(break_line(trim(&line[cut..])));
    out
}

/// Lines as slides of at most four, as even as they come (5 lines are 3 and 2, not 4 and 1).
fn slides_from(lines: &[String]) -> Vec<Vec<String>> {
    let len = lines.len();
    let n = len.div_ceil(SLIDE_LINES);
    // Math.round for the positive numbers here
    let at = |i: usize| (((i * len) as f64) / (n as f64) + 0.5).floor() as usize;
    (0..n).map(|i| lines[at(i)..at(i + 1)].to_vec()).collect()
}

/// A text that is read, not sung (a prayer), as presses of Ďalej: at most four lines on a slide, a new one for each
/// paragraph, and a line of the text broken in two is never split between slides.
pub fn text_steps(label: &str, text: &str) -> Vec<Step> {
    let mut slides: Vec<Vec<String>> = vec![];
    for paragraph in re!(r"\n{2,}").split(text) {
        slides.push(vec![]);
        for line in paragraph.split('\n').map(|l| break_line(trim(l))) {
            let filled = slides.last().map_or(0, |s| s.len());
            if filled > 0 && filled + line.len() > SLIDE_LINES {
                slides.push(vec![]);
            }
            slides.last_mut().expect("a slide").extend(line);
        }
    }
    let of = slides.len();
    slides.into_iter().enumerate().map(|(i, lines)| Step { label: label.into(), note: String::new(), lines, part: i + 1, of }).collect()
}

const PLAYED: &str = r"^(intro|predohra|medzihra|dohra|predel|s[oó]lo|coda|outro)\b\s*(:?)\s*(.*)$";
const PLAYED_LABEL: [(&str, &str); 9] = [
    ("intro", "Intro"),
    ("predohra", "Predohra"),
    ("medzihra", "Medzihra"),
    ("dohra", "Dohra"),
    ("predel", "Predel"),
    ("solo", "Sólo"),
    ("sólo", "Sólo"),
    ("coda", "Coda"),
    ("outro", "Outro"),
];

/// "Intro: /: Em C Am G H7 :/", "medzihra", "sólo:": played, not sung. Its label and what stands after it.
fn played_of(line: &str) -> Option<(String, String)> {
    let m = re!(PLAYED, "i").find(line)?;
    // a sung line can start with the same word ("Sólo pre teba…"): a played one has a colon, nothing more, or only chords
    if !(!m.get(2).is_empty() || m.get(3).is_empty() || is_chord_line(m.get(3))) {
        return None;
    }
    let key = m.get(1).to_lowercase();
    let label = PLAYED_LABEL.iter().find(|p| p.0 == key.as_str()).map_or(m.get(1), |p| p.1);
    Some((label.to_string(), js::one_line(m.get(3))))
}

const MARK: &str = r"^(?:®\s*:?|R(?:ef(?:r[eé]n)?)?\.?\s*:|\d{1,2}\s*[.)]|B\s*[:.]|(?:Bridge|bridge|BRIDGE|Mostík|Mostik)\s*[:.]?)\s*";
const REFRAIN: &str = r"^(?:®|R(?:ef(?:r[eé]n)?)?\.?\s*:)\s*:?\s*";
const REFRAIN_END: &str = r"\s*®\s*:?\s*(?:\.{2,}|…)?\s*$";
const VERSE: &str = r"^(\d{1,2})\s*[.)]\s*";
const BRIDGE: &str = r"^(?:B\s*[:.]|(?:Bridge|bridge|BRIDGE|Mostík|Mostik)\s*[:.]?)(?:\s+|$)";

/// "®: C G" and "1. Am F" are a mark with the chords of the line below it: the mark alone.
fn mark_alone(line: &str) -> String {
    match re!(MARK).find(line) {
        Some(m) if line.len() > m.end() && is_chord_line(&line[m.end()..]) => trim(m.get(0)).to_string(),
        _ => line.to_string(),
    }
}

/// The first words of a stanza as the draft compares them: no dots or spaces at the end, lower case.
fn said_of(words: &[String]) -> String {
    re!(r"[.…\s]+$").replace(&words.join(" "), |_| String::new()).to_lowercase()
}

fn nonempty(lines: Vec<String>) -> Vec<String> {
    lines.into_iter().filter(|l| !l.is_empty()).collect()
}

/// The sections of a draft, and the order they come in.
struct Draft {
    sections: Vec<DraftSection>,
    order: Vec<String>,
    verse: i64,
    /// index of the refrain among the sections
    refrain: Option<usize>,
    numbered_song: bool,
}
struct DraftSection {
    label: String,
    note: String,
    lines: Vec<String>,
}
impl Draft {
    /// a second [2] is [2b], a second [Medzihra] is [Medzihra2]
    fn add(&mut self, label: &str, note: &str, lines: Vec<String>) -> usize {
        let mut name = label.to_string();
        let mut k: u32 = 2;
        while self.sections.iter().any(|s| s.label == name) {
            name = if label.ends_with(|c: char| c.is_ascii_digit()) { format!("{label}{}", (96 + k) as u8 as char) } else { format!("{label}{k}") };
            k += 1;
        }
        self.sections.push(DraftSection { label: name.clone(), note: note.into(), lines });
        self.order.push(name);
        self.sections.len() - 1
    }

    /// The sung lines of one stanza, up to a played part or the stanza's end.
    fn sing(&mut self, mut lines: Vec<String>) {
        if lines.is_empty() {
            return;
        }
        let defines = re!(REFRAIN, "i").test(&lines[0]);
        // "®:" closing a verse sings the refrain after it
        let again = !defines && re!(REFRAIN_END).test(lines.last().expect("a line"));
        if again {
            let last = lines.len() - 1;
            let cut = re!(REFRAIN_END).replace(&lines[last], |_| String::new());
            lines[last] = cut;
        }
        if defines {
            let first = re!(REFRAIN, "i").replace(&lines[0], |_| String::new());
            let words = nonempty(std::iter::once(first).chain(lines[1..].iter().cloned()).map(|l| re!(REFRAIN_END).replace(&l, |_| String::new())).collect());
            let said = said_of(&words);
            match self.refrain {
                // "®:" alone, or with the refrain's first words as a reminder, sings the refrain again
                Some(r) if words.is_empty() || (len16(&said) < 30 && self.sections[r].lines.join(" ").to_lowercase().starts_with(&said)) => {
                    let label = self.sections[r].label.clone();
                    self.order.push(label);
                }
                None if !words.is_empty() => {
                    let r = self.add("R", "", words);
                    self.refrain = Some(r);
                }
                _ => {}
            }
            return;
        }
        let words = nonempty(lines);
        if !words.is_empty() {
            let numbered: Option<i64> = re!(VERSE).find(&words[0]).map(|m| m.get(1).parse().unwrap_or(0));
            let said = said_of(&words);
            // "Na na na…" standing alone: the first words of a section sung before, sung again
            let before = if numbered.is_none() && re!(r"(\.{2,}|…)\s*$").test(words.last().expect("a word")) && len16(&said) < 40 {
                self.sections.iter().position(|s| s.lines.join(" ").to_lowercase().starts_with(&said))
            } else {
                None
            };
            if let Some(b) = before {
                let label = self.sections[b].label.clone();
                self.order.push(label);
            } else if re!(BRIDGE).test(&words[0]) {
                let first = re!(BRIDGE).replace(&words[0], |_| String::new());
                self.add("B", "", nonempty(std::iter::once(first).chain(words[1..].iter().cloned()).collect()));
            } else if numbered.is_some() || !self.numbered_song {
                self.verse = numbered.unwrap_or(self.verse + 1);
                let first = re!(VERSE).replace(&words[0], |_| String::new());
                let label = self.verse.to_string();
                self.add(&label, "", nonempty(std::iter::once(first).chain(words[1..].iter().cloned()).collect()));
            } else if self.refrain.is_none() {
                // a stanza without a number among numbered verses is the refrain
                let r = self.add("R", "", words);
                self.refrain = Some(r);
            } else {
                // with a refrain already there it gets the next free letter, for whoever prepares the song to name
                let free = ('B'..='P').find(|c| !self.sections.iter().any(|x| x.label == c.to_string())).map_or("B".to_string(), |c| c.to_string());
                self.add(&free, "", words);
            }
        }
        if again {
            if let Some(r) = self.refrain {
                let label = self.sections[r].label.clone();
                self.order.push(label);
            }
        }
    }
}

/// The zápis a song starts with, from its chords-over-words source: numbered verses, the refrain where ® starts a
/// stanza (or a stanza stands without a number among numbered verses), again wherever ®: ends one or its first words
/// stand alone with dots, B: as the bridge, Intro and Medzihra lines as sections without words. Good enough to project
/// at once; whoever prepares the song fixes the breaks and the order by hand.
pub fn draft_slides(content: &str) -> String {
    let text = content.replace("\r\n", "\n").replace('\r', "\n").replace(|c| matches!(c, '\u{a0}' | '\u{2007}' | '\u{202f}'), " ");
    // chord lines go, lines of marks (®:) and played parts stay; {inline} chords go from the words
    let lines: Vec<String> = text
        .split('\n')
        .map(|l| mark_alone(trim(l)))
        .filter(|l| l.is_empty() || played_of(l).is_some() || !is_chord_line(l) || is_mark_line(l))
        .map(|l| if played_of(&l).is_some() { l } else { js::one_line(&re!(r"\{[^}]*\}").sub(&l, "")) })
        .collect();
    // a song whose verses are numbered: some stanza starts with "1."
    let numbered_song = lines.iter().enumerate().any(|(i, l)| re!(r"^1\s*[.)]\s*\S").test(l) && (i == 0 || lines[i - 1].is_empty()));
    let mut d = Draft { sections: vec![], order: vec![], verse: 0, refrain: None, numbered_song };
    let mut stanza: Vec<String> = vec![];
    for l in lines.into_iter().chain(std::iter::once(String::new())) {
        let played = if l.is_empty() { None } else { played_of(&l) };
        if !l.is_empty() && played.is_none() {
            stanza.push(l);
            continue;
        }
        d.sing(std::mem::take(&mut stanza));
        if let Some((label, note)) = played {
            d.add(&label, &note, vec![]);
        }
    }
    let body = d.sections.iter().map(|s| {
        let flat: Vec<String> = s.lines.iter().flat_map(|l| break_line(l)).collect();
        let slides = slides_from(&flat).iter().map(|x| x.join("\n")).collect::<Vec<_>>().join("\n\n");
        let note = if s.note.is_empty() { String::new() } else { format!(" {}", s.note) };
        trim_end(&format!("[{}]{note}\n{slides}", s.label)).to_string()
    });
    let mut out = vec![format!("Poradie: {}", d.order.join(" "))];
    out.extend(body);
    out.join("\n\n") + "\n"
}

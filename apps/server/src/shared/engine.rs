//! packages/engine: chords in a song's text. Pure functions.
use crate::{js, re};

const CZ: [&str; 12] = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "B", "H"];

fn token() -> &'static js::Re {
    // see chords.js for what each part of a chord's name lets through
    re!(r"^(\()?([A-GH])(#|b|s(?!us))?((?:maj|min|mi|m|dim|aug|sus|add)?(?:[0-9]+(?:\/[0-9]{1,2})?)?(?:(?:maj|sus|add)[0-9]*)?(?:[#b][0-9]+|[+#-]|(?<=[0-9])b)?(?:\((?:(?:maj|sus|add)[0-9]+|[#b][0-9]+)\))?)(?:\/([A-GH])(#|b|s(?!us))?)?(\))?$", "i")
}
fn is_marker(t: &str) -> bool {
    re!(r"^(®:|®|:|\/:|:\/|\/|-|x[0-9]+|\(?[0-9]+x\)?)$", "i").test(t)
}
fn is_chord_pair(t: &str) -> bool {
    t.contains('-') && t.split('-').all(|p| token().test(p))
}
fn words(line: &str) -> impl Iterator<Item = &str> {
    line.split(|c| c == ',' || js::is_space(c)).filter(|w| !w.is_empty())
}
/// A line of only refrain or repeat marks (®:, ®, /:, :/, x2, 4x): a chord line for layout, but words for Texty.
pub fn is_mark_line(line: &str) -> bool {
    let mut w = words(line).peekable();
    w.peek().is_some() && w.all(is_marker)
}
pub fn is_chord_line(line: &str) -> bool {
    let mut w = words(line).peekable();
    // most lines are words: a chord starts with a letter A to H or a mark
    w.peek().is_some() && w.all(|t| t.starts_with(|c: char| c.is_ascii()|| c == '®') && (token().test(t) || is_marker(t) || is_chord_pair(t)))
}

/// A song with a "Bb" in it writes B for the Slovak H.
pub fn international(content: &str) -> bool {
    re!(r"\bBb").test(content)
}
pub fn note_to_semitone(letter: &str, accidental: &str, international: bool) -> Option<i64> {
    let flat = accidental.eq_ignore_ascii_case("b") || accidental.eq_ignore_ascii_case("s");
    let base = match letter.to_ascii_uppercase().as_str() {
        "H" => return Some(11),
        "B" => return Some(if flat || !international { 10 } else { 11 }),
        "C" => 0,
        "D" => 2,
        "E" => 4,
        "F" => 5,
        "G" => 7,
        "A" => 9,
        _ => return None,
    };
    Some(if accidental == "#" { (base + 1) % 12 } else if flat { (base + 11) % 12 } else { base })
}
/// In Slovak notation: B is B flat, H is B.
pub fn semitone_to_note(semitone: i64) -> &'static str {
    CZ[semitone.rem_euclid(12) as usize]
}
pub fn transpose_chord_token(t: &str, steps: i64, international: bool) -> String {
    let Some(m) = token().find(t) else {
        // "F-G", two chords on one beat: each moves
        return if is_chord_pair(t) { t.split('-').map(|p| transpose_chord_token(p, steps, international)).collect::<Vec<_>>().join("-") } else { t.into() };
    };
    let Some(root) = note_to_semitone(m.get(2), m.get(3), international) else { return t.into() };
    let mut out = format!("{}{}{}", m.get(1), semitone_to_note(root + steps), m.get(4));
    if let Some(bass) = m.at(5) {
        out.push('/');
        match note_to_semitone(bass, m.get(6), international) {
            Some(b) => out += semitone_to_note(b + steps),
            None => out += &format!("{bass}{}", m.get(6)),
        }
    }
    out + m.get(7)
}
pub fn transpose_chord_line(line: &str, steps: i64, international: bool) -> String {
    // every chord keeps the column it had, so it stays over its syllable; a chord that got longer pushes the next one
    // right only as far as needed, and the one after that is back in its column where the spacing allows
    let (mut out, mut orig, mut sep) = (String::new(), 0i64, "");
    for part in re!(r"([\s,]+)").split(line) {
        if part.is_empty() {
            continue;
        }
        orig += js::len16(part) as i64;
        if part.chars().all(|c| c == ',' || js::is_space(c)) {
            sep = part;
            continue;
        }
        let want = orig - js::len16(part) as i64 - js::len16(&out) as i64;
        let core = sep.trim_end_matches(' ');
        let len = js::len16(core) as i64;
        let min = if out.is_empty() { want } else { len + (core.len() < sep.len()) as i64 };
        out += core;
        out += &" ".repeat((min.max(want) - len).max(0) as usize);
        sep = "";
        if is_marker(part) { out += part } else { out += &transpose_chord_token(part, steps, international) }
    }
    out + sep
}
/// Also at 0 steps, so the notation gets respelled to Slovak.
pub fn transpose_content(content: &str, steps: i64) -> String {
    let int = international(content);
    let line = |l: &str| {
        if is_chord_line(l) { transpose_chord_line(l, steps, int) } else { re!(r"\{([^}]+)\}", "g").replace_all(l, |m| format!("{{{}}}", transpose_chord_line(m.get(1), steps, int))) }
    };
    content.split('\n').enumerate().map(|(_, l)| line(l.strip_suffix('\r').unwrap_or(l))).collect::<Vec<_>>().join("\n")
}

/// Normalise line endings and odd spaces, keep everything else as written.
pub fn normalize_content(content: &str) -> String {
    ODD.with(|odd| content.replace("\r\n", "\n").replace('\r', "\n").replace(|c| odd.contains(&c), " "))
}
thread_local!(static ODD: Vec<char> = vec!['\u{a0}', '\u{2007}', '\u{202f}']);
/// The words only: chord lines and {inline} chords removed, ® kept as the refrain mark. For search and Texty.
pub fn lyrics_of(content: &str) -> String {
    let lines: Vec<_> = normalize_content(content).split('\n').filter(|l| !is_chord_line(l) || is_mark_line(l)).map(|l| {
        let l = re!(r"\{[^}]*\}", "g").sub(l, "");
        js::trim(&re!(r"[ \t]+", "g").sub(&l, " ")).to_string()
    }).collect();
    js::trim(&re!(r"\n{3,}", "g").sub(&lines.join("\n"), "\n\n")).to_string()
}

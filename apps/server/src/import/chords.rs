//! Port of lib/server/import/chords.ts: chords, and the intermediate form (IR) every import source produces. `render_ir`
//! makes the chords-over-lyrics text Partsheet stores.
use crate::import::php::{rtrim, trim};
use crate::js;
use crate::re;

#[derive(Clone, Debug, PartialEq)]
pub struct Segment {
    pub chord: String,
    pub text: String,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Ir {
    Lyric(Vec<Segment>),
    ChordOnly(Vec<String>),
    Marker(String),
    Blank,
}

fn seg(chord: &str, text: &str) -> Segment {
    Segment { chord: chord.into(), text: text.into() }
}

/// Turns one chord into the songbook's form: a lowercase root is minor (c# → C#m), "mi" is "m" (Dmi → Dm), A#/Bb is B, a
/// bass after a backslash (A\C#) comes after a slash. With english, a bare B means B natural and becomes H.
pub fn normalize_chord(chord: &str, english: bool) -> String {
    let chord = trim(chord).replace('\\', "/");
    // brackets stay as they are, with no space after them
    let from = chord.find(|c| !matches!(c, '(' | ' ' | '\t' | '\n' | '\r' | '\0' | '\x0b')).unwrap_or(chord.len());
    if chord.starts_with('(') {
        return "(".repeat(chord[..from].matches('(').count()) + &normalize_chord(&chord[from..], english);
    }
    if chord.is_empty() || chord == "N.C." || chord.to_uppercase() == "NC" {
        return chord;
    }
    let mut it = chord.chars();
    let letter = it.next().unwrap();
    if !matches!(letter, 'A'..='H' | 'a'..='h') {
        return chord;
    }
    let after = &chord[1..];
    let accidental = match after.chars().next() {
        Some(c @ ('#' | 'b')) => c.to_string(),
        _ => String::new(),
    };
    let tail = &after[accidental.len()..];
    let remap = |root: &str| match root {
        "A#" | "Bb" => "B".to_string(),
        "B" => if english { "H".into() } else { "B".into() },
        r => r.to_string(),
    };
    // with the "mi" suffix, B is the natural one: Bmi is Hm even in Slovak and Czech content
    let mi_suffix = tail.starts_with("mi") && !tail[2..].starts_with(|c: char| c.is_ascii_lowercase());
    let root = if letter.to_ascii_uppercase() == 'B' && accidental.is_empty() && mi_suffix {
        "H".to_string()
    } else {
        remap(&format!("{}{}", letter.to_ascii_uppercase(), accidental))
    };
    let mut rest = if mi_suffix { format!("m{}", &tail[2..]) } else { tail.to_string() };
    if letter.is_ascii_lowercase() && !rest.starts_with('m') {
        rest = format!("m{rest}");
    }
    let rest = re!(r"/([A-Ha-h])([#b]?)", "u").replace_all(&rest, |m| format!("/{}", remap(&format!("{}{}", m.get(1).to_ascii_uppercase(), m.get(2)))));
    root + &rest
}

// also "(G" opening a bracket, Es and As, D7/9, D5+, C#m5b and A4sus; the engine, which shows and transposes, knows the same
fn chord_re(s: &str) -> bool {
    re!(r"^\(?([A-Ha-h][#b]?|[AE]s(?!us))(m|mi|maj|min|dim|aug|sus|add|M)?(\d+(\/\d{1,2})?b?)?(sus\d*)?(add\d+)?\+?([\/\\][A-Ha-h][#b]?)?[)(\d]*$", "u").test(s)
}

/// Does the token look like a chord, or like what stands among chords (N.C., %, /: :/, 2x, dashes)?
pub fn is_chord_token(tok: &str) -> bool {
    let tok = trim(tok);
    if tok.is_empty() {
        return false;
    }
    if tok == "N.C." || tok == "%" {
        return true;
    }
    if re!(r"^/?:?$").test(tok) || re!(r"^\d+x$", "i").test(tok) || re!(r"^x\d+$", "i").test(tok) || re!(r"^[-–—]+$", "u").test(tok) {
        return true;
    }
    // "F-G": two chords on one beat
    tok.split('-').all(chord_re)
}

/// Is every word on the line a chord?
pub fn is_chord_line(line: &str) -> bool {
    let words: Vec<&str> = trim(line).split(js::is_space).filter(|w| !w.is_empty()).collect();
    !words.is_empty() && words.iter().all(|w| is_chord_token(w))
}

/// One lyric line of segments → [chord line, lyric line], each chord over the start of its text.
pub fn render_segments(segments: &[Segment], english: bool) -> (String, String) {
    let mut chord_line = String::new();
    let mut lyric_line = String::new();
    let mut before: Option<&Segment> = None;
    for s in segments {
        // "G (C)": the chord to choose instead stands beside the main one, which keeps its word
        let other = before.is_some_and(|b| b.chord != "" && b.text == "") && re!(r"^\(.+\)$").test(&s.chord);
        before = Some(s);
        let chord = normalize_chord(&s.chord, english);
        if !chord.is_empty() {
            let col = lyric_line.chars().count();
            let cl = chord_line.chars().count();
            if cl < col {
                chord_line += &" ".repeat(col - cl);
            } else if !chord_line.is_empty() {
                chord_line += " ";
            }
            // the chord before runs past this one's place: the lyric moves right under it, but a word is never torn
            let in_word = re!(r"\p{L}$", "u").test(&lyric_line) && re!(r"^\p{L}", "u").test(&s.text);
            let cl = chord_line.chars().count();
            if cl > col && !in_word && !other {
                lyric_line += &" ".repeat(cl - col);
            }
            chord_line += &chord;
        }
        lyric_line += &s.text;
    }
    (rtrim(&chord_line).to_string(), rtrim(&lyric_line).to_string())
}

/// A chord line over a lyric line → segments: a chord at column C takes the text from C to the next chord.
pub fn two_line_to_segments(chord_line: &str, lyric_line: &str) -> Vec<Segment> {
    let mut tokens: Vec<(usize, String)> = vec![];
    let mut cur = String::new();
    let mut start = 0;
    for (i, ch) in chord_line.chars().enumerate() {
        if ch == ' ' || ch == '\t' || ch == '\u{a0}' {
            if !cur.is_empty() {
                tokens.push((start, std::mem::take(&mut cur)));
            }
            start = 0;
        } else {
            if cur.is_empty() {
                start = i;
            }
            cur.push(ch);
        }
    }
    if !cur.is_empty() {
        tokens.push((start, cur));
    }
    if tokens.is_empty() {
        return vec![seg("", lyric_line)];
    }
    let lyric: Vec<char> = lyric_line.chars().collect();
    let text = |a: usize, b: usize| -> String { lyric[a.min(lyric.len())..b.min(lyric.len())].iter().collect() };
    let mut segs = vec![];
    if tokens[0].0 > 0 {
        segs.push(seg("", &text(0, tokens[0].0)));
    }
    for (i, (col, chord)) in tokens.iter().enumerate() {
        let next = if i + 1 < tokens.len() { tokens[i + 1].0 } else { lyric.len().max(*col) };
        let t = if *col <= lyric.len() { text(*col, next) } else { String::new() };
        segs.push(Segment { chord: chord.clone(), text: t });
    }
    segs
}

/// The IR as the songbook's text.
pub fn render_ir(lines: &[Ir], english: bool) -> String {
    let mut out: Vec<String> = vec![];
    for ln in lines {
        match ln {
            Ir::Blank => out.push(String::new()),
            Ir::Marker(t) => out.push(rtrim(t).to_string()),
            Ir::ChordOnly(chords) => out.push(rtrim(&chords.iter().map(|c| normalize_chord(c, english)).filter(|c| !c.is_empty()).collect::<Vec<_>>().join("  ")).to_string()),
            Ir::Lyric(segs) => {
                let (c, l) = render_segments(segs, english);
                if trim(&c).is_empty() {
                    out.push(l);
                } else {
                    out.push(c);
                    out.push(l);
                }
            }
        }
    }
    normalize_output(&out.join("\n"))
}

/// No trailing spaces, at most one blank line in a row, none at the start or end.
pub fn normalize_output(text: &str) -> String {
    let mut out: Vec<&str> = vec![];
    let mut blank = 0;
    let norm = text.replace("\r\n", "\n").replace('\r', "\n");
    for raw in norm.split('\n') {
        let l = rtrim(raw);
        if l.is_empty() {
            blank += 1;
            if blank > 1 {
                continue;
            }
        } else {
            blank = 0;
        }
        out.push(l);
    }
    while out.first() == Some(&"") {
        out.remove(0);
    }
    while out.last() == Some(&"") {
        out.pop();
    }
    out.join("\n")
}

/// 'sk' | 'cz' | 'en' | 'other', from the words of a song.
pub fn detect_language(text: &str) -> &'static str {
    let t = text.to_lowercase();
    let has = |re: &js::Re| re.test(&t);
    if has(re!(r"[ľĺŕôä#]", "u")) && has(re!(r"[ľĺŕô]", "u")) {
        return "sk";
    }
    if has(re!(r"[řěů]", "u")) {
        return "cz";
    }
    let cz_words = re!(r"(?<![\p{L}\p{N}_])(jsem|jsi|jsme|mezi|jako|ktery|proto|vsak|jeste|divka)(?![\p{L}\p{N}_])", "u");
    let sk_words = re!(r"(?<![\p{L}\p{N}_])(som|sme|ako|ktory|preto|vsetko|ved|este|aby|ked|dievca)(?![\p{L}\p{N}_])", "u");
    if has(re!(r"[áčďéíňóšťúýž]", "u")) {
        if has(re!(r"[ôä]", "u")) {
            return "sk";
        }
        if has(cz_words) {
            return "cz";
        }
        if has(sk_words) {
            return "sk";
        }
        return "cz";
    }
    if has(cz_words) {
        return "cz";
    }
    if has(sk_words) {
        return "sk";
    }
    let ascii = re!(r"[a-z]", "g").all(&t).count() as f64;
    let all = re!(r"\p{L}", "gu").all(&t).count().max(1) as f64;
    if ascii / all > 0.95 { "en" } else { "other" }
}

/// 'easy' = open chords only, 'barreMinor' (Hm, F#m…), 'barreMajor' (F, B, H…).
fn classify_chord(chord: &str) -> &'static str {
    let Some(m) = re!(r"^([A-Ha-h])([#b]?)").find(chord) else { return "easy" };
    let root = format!("{}{}", m.get(1).to_ascii_uppercase(), m.get(2));
    let minor = re!(r"^m(?!aj)").test(&chord[m.end()..]);
    if minor {
        if ["A", "E", "D"].contains(&root.as_str()) { "easy" } else { "barreMinor" }
    } else if ["C", "D", "E", "G", "A"].contains(&root.as_str()) {
        "easy"
    } else {
        "barreMajor"
    }
}

/// How hard the song is to play, from its chords: barre chords make it normal, many of them hard.
pub fn detect_difficulty(content: &str) -> &'static str {
    let mut chords: Vec<&str> = vec![];
    for line in content.split('\n') {
        if !is_chord_line(line) {
            continue;
        }
        for tok in trim(line).split(js::is_space).filter(|t| !t.is_empty()) {
            if re!(r"^[A-Ha-h][#b]?").test(tok) && !chords.contains(&tok) {
                chords.push(tok);
            }
        }
    }
    if chords.is_empty() {
        return "normal";
    }
    let (mut major, mut minor) = (0, 0);
    for c in &chords {
        match classify_chord(c) {
            "barreMajor" => major += 1,
            "barreMinor" => minor += 1,
            _ => {}
        }
    }
    if major >= 2 || major + minor >= 4 {
        "hard"
    } else if major + minor >= 1 || chords.len() >= 7 {
        "normal"
    } else {
        "easy"
    }
}

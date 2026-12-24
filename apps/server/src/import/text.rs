//! Songs from text: a paste or an uploaded file with chords over the lyrics or inline [C], one song or many
//! (php/import/scrapers.php, parsers.php and meta.php on the old site).
use std::collections::HashSet;

use crate::import::chords::{is_chord_line, is_chord_token, two_line_to_segments, Ir, Segment};
use crate::import::format::{is_junk_line, is_pure_marker, line_starts_section};
use crate::import::html::decode_entities;
use crate::import::php::{rtrim, trim};
use crate::js;
use crate::re;

const B0: &str = r"(?<![\p{L}\p{N}_])";
const B1: &str = r"(?![\p{L}\p{N}_])";

/// Text where every chord stands between two \x01 → IR. Used by sources with inline chords.
pub fn marked_to_ir(marked: &str) -> Vec<Ir> {
    let marked = decode_entities(marked).replace('\u{a0}', " ").replace('\t', "");
    let mut ir = vec![];
    for line in marked.split('\n') {
        let mut parts = line.split('\x01');
        let leading = parts.next().unwrap_or("");
        let mut segments: Vec<Segment> = vec![];
        let mut chords: Vec<String> = vec![];
        if !leading.is_empty() {
            segments.push(Segment { chord: String::new(), text: leading.into() });
        }
        let rest: Vec<&str> = parts.collect();
        for pair in rest.chunks(2) {
            let chord = pair[0];
            let text = pair.get(1).copied().unwrap_or("");
            segments.push(Segment { chord: chord.into(), text: text.into() });
            if !trim(chord).is_empty() {
                chords.push(chord.into());
            }
        }
        let lyric: String = segments.iter().map(|s| s.text.as_str()).collect();
        if trim(&lyric).is_empty() && chords.is_empty() {
            ir.push(Ir::Blank);
        } else if re!(r"^[\s,._\-|]*$", "u").test(&lyric) && !chords.is_empty() {
            ir.push(Ir::ChordOnly(chords));
        } else {
            ir.push(Ir::Lyric(segments));
        }
    }
    ir
}

/// "[Em] [A] (4x)", "/: [G] [C] :/" or "Predohra: [G] [C]": chords without words, with a name or a repeat, as a chord line
/// ("Em A 4x"); None for a line with words.
fn chords_alone(line: &str) -> Option<String> {
    let rest = re!(r"\[([^\]]{1,10})\]", "gu").replace_all(line, |m| if is_chord_token(trim(m.get(1))) { "\x01".into() } else { m.get(0).into() });
    let m = re!(r"^\s*(\p{L}+\s*:)?((?:[\s\x01|/]|:/|/:|\(?\d+\s*[x×]\)?)*)$", "u").find(&rest)?;
    if !m.get(2).contains('\x01') {
        return None;
    }
    let times = re!(r"(\d+)\s*[x×]", "u").find(m.get(2)).map(|t| t.get(1).to_string()).unwrap_or_else(|| if m.get(2).contains("/:") { "2".into() } else { String::new() });
    // a "/" between two groups of chords stays, "/:" and ":/" are the repeat above
    let mut chords: Vec<String> = vec![];
    for c in re!(r"\[([^\]]{1,10})\]|(?<=\s)/(?=\s)", "gu").all(line) {
        chords.push(trim(if c.at(1).is_some() { c.get(1) } else { c.get(0) }).to_string());
    }
    let mut parts: Vec<String> = vec![];
    if let Some(name) = m.at(1) {
        parts.push(re!(r"\s+:", "u").sub(name, ":"));
    }
    parts.extend(chords);
    if !times.is_empty() {
        parts.push(format!("{times}x"));
    }
    Some(parts.into_iter().filter(|p| !p.is_empty()).collect::<Vec<_>>().join(" "))
}

/// Plain text with chords over the lyrics, or with inline [C] chords → IR.
pub fn plaintext_to_ir(text: &str) -> Vec<Ir> {
    // "([D7])" is the chord (D7), its brackets are not words; "[G (C)]" is G with C to choose instead, two chords
    let text = text.replace("\r\n", "\n").replace('\r', "\n").replace('\t', "    ");
    let text = re!(r"\(\[([^\]\n]{1,8})\]\)", "u").replace_all(&text, |m| if is_chord_token(trim(m.get(1))) { format!("[({})]", trim(m.get(1))) } else { m.get(0).into() });
    let text = re!(r"\[([^\]()\n]{1,8})\(([^\]()\n]{1,8})\)\]", "u").replace_all(&text, |m| {
        let (a, b) = (m.get(1), m.get(2));
        if !is_chord_token(&format!("{a}({b})")) && is_chord_token(trim(a)) && is_chord_token(trim(b)) { format!("[{}][({})]", trim(a), trim(b)) } else { m.get(0).into() }
    });
    // inline [chord]? [Chorus] and [Bridge] are marks, not chords starting with C or B
    let inline = re!(r"\[([^\]\r\n]{1,10})\]", "gu").all(&text).any(|m| is_chord_token(trim(m.get(1))));
    let lines: Vec<&str> = text.split('\n').collect();
    let mut ir = vec![];
    if inline {
        for line in &lines {
            let alone = chords_alone(line);
            if trim(line).is_empty() {
                ir.push(Ir::Blank);
            } else if let Some(alone) = alone {
                if is_chord_line(&alone) {
                    ir.push(Ir::ChordOnly(alone.split(' ').map(str::to_string).collect()));
                } else {
                    ir.push(Ir::Lyric(vec![Segment { chord: String::new(), text: alone }]));
                }
            } else if is_pure_marker(line) {
                ir.push(Ir::Marker(rtrim(line).into()));
            } else {
                let marked = re!(r"\[([^\]]{1,10})\]", "gu").replace_all(line, |m| if is_chord_token(trim(m.get(1))) { format!("\x01{}\x01", m.get(1)) } else { m.get(0).into() });
                ir.extend(marked_to_ir(&marked));
            }
        }
        return ir;
    }
    let mut i = 0;
    while i < lines.len() {
        let line = lines[i];
        if trim(line).is_empty() {
            ir.push(Ir::Blank);
        } else if is_chord_line(line) {
            let next = lines.get(i + 1).copied().unwrap_or("");
            // only a mark alone ("R:", "1.") parts a chord line from its lyric; "R: text" is a lyric line
            if !trim(next).is_empty() && !is_chord_line(next) && !is_pure_marker(next) {
                ir.push(Ir::Lyric(two_line_to_segments(line, next)));
                i += 1;
            } else {
                ir.push(Ir::ChordOnly(trim(line).split(js::is_space).filter(|w| !w.is_empty()).map(str::to_string).collect()));
            }
        } else if is_pure_marker(line) {
            ir.push(Ir::Marker(rtrim(line).into()));
        } else {
            ir.push(Ir::Lyric(vec![Segment { chord: String::new(), text: rtrim(line).into() }]));
        }
        i += 1;
    }
    ir
}

/// "Song – Artist" → [title, artist]; artist_first reads "Artist – Song".
pub fn split_title_artist(s: &str, artist_first: bool) -> (String, String) {
    let s = trim(s);
    for sep in ["–", "—", " - ", " : ", ":"] {
        if let Some(pos) = s.find(sep) {
            let a = trim(&s[..pos]).to_string();
            let b = trim(&s[pos + sep.len()..]).to_string();
            return if artist_first { (b, a) } else { (a, b) };
        }
    }
    (s.to_string(), String::new())
}

/// The title without a source's note in brackets (about chords, a version, capo), but with a real subtitle.
pub fn clean_title(title: &str) -> String {
    let t = re!(r"\s*\((?:[^)]*(?:akord|spr[aá]vn|verzi|oprav|capo|tab|naozaj|correct|chords?)[^)]*)\)\s*$", "iu").sub(title, "");
    if !trim(&t).is_empty() { trim(&t).to_string() } else { trim(title).to_string() }
}

/// Words without diacritics, two letters or more, each once: to compare titles.
pub fn tokens(s: &str) -> Vec<String> {
    let lower = s.to_lowercase();
    let no_marks: String = js::nfkd(&lower).chars().filter(|c| !js::is_mark(*c)).collect();
    let ascii: String = no_marks.chars().filter(|c| c.is_ascii()).collect();
    let spaced: String = ascii.chars().map(|c| if c.is_ascii_lowercase() || c.is_ascii_digit() { c } else { ' ' }).collect();
    let mut out: Vec<String> = vec![];
    for t in spaced.split(' ') {
        if t.len() >= 2 && !out.iter().any(|x| x == t) {
            out.push(t.to_string());
        }
    }
    out
}

/// Normalized title preserving digits and single-letter initials ("Rock and roll 2", "S.O.S.").
pub fn title_key(s: &str) -> String {
    let no_marks: String = js::nfkd(&s.to_lowercase()).chars().filter(|c| !js::is_mark(*c)).collect();
    let spaced: String = no_marks.chars().map(|c| if c.is_ascii_lowercase() || c.is_ascii_digit() { c } else { ' ' }).collect();
    spaced.split(' ').filter(|x| !x.is_empty()).collect::<Vec<_>>().join(" ")
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SongMeta {
    pub capo: i64,
    pub difficulty: &'static str,
}

fn roman_or_int(s: &str) -> i64 {
    if re!(r"^\d+$").test(s) {
        return js::number(s) as i64;
    }
    match s.to_lowercase().as_str() {
        "i" => 1,
        "ii" => 2,
        "iii" => 3,
        "iv" => 4,
        "v" => 5,
        "vi" => 6,
        "vii" => 7,
        "viii" => 8,
        "ix" => 9,
        "x" => 10,
        "xi" => 11,
        "xii" => 12,
        _ => 0,
    }
}

const CAPO_CORE: &str = r"(?:capo|kapod[aá]ster)\s+(?:na\s+)?([ivxlcdm]+|\d+)\.?\s*(?:pra[žz](?:ec|ci|cu))?\.?";

/// Takes capo, key, tempo and difficulty lines out of a song: (what they said, the song without them).
pub fn strip_song_meta(body: &str) -> (SongMeta, String) {
    let mut meta = SongMeta { capo: 0, difficulty: "" };
    let mut out: Vec<String> = vec![];
    for line in body.split('\n') {
        let mut t = trim(line).to_string();
        if t.is_empty() {
            out.push(line.into());
            continue;
        }
        // capo as the whole line: "Capo 2", "capo II.", "Capo 2 (original 0)"
        if let Some(m) = re!(&format!(r"^{CAPO_CORE}(.*)$"), "iu").find(&t) {
            let val = roman_or_int(m.get(1));
            if (1..=12).contains(&val) {
                meta.capo = val;
                continue;
            }
        }
        // capo set right of a chord line: "Cmj7          Kapodaster III."
        if let Some(m2) = re!(&format!(r"^(.*?)\s{{2,}}{CAPO_CORE}\s*$"), "iu").find(line) {
            let val = roman_or_int(m2.get(2));
            if (1..=12).contains(&val) {
                meta.capo = val;
                let rest = rtrim(m2.get(1));
                if !rest.is_empty() {
                    out.push(rest.into());
                }
                continue;
            }
        }
        if let Some(d) = re!(r"^(easy|normal|hard)\s*,?\s*$", "iu").find(&t) {
            meta.difficulty = match d.get(1).to_lowercase().as_str() {
                "easy" => "easy",
                "normal" => "normal",
                _ => "hard",
            };
            continue;
        }
        // the original key noted right of the chords
        if let Some(o) = re!(r"^(.*?)\s{2,}orig(in[aá]l)?\.?\s*(?:od\s+\S+)?\s*$", "iu").find(line) {
            let rest = rtrim(o.get(1));
            if !rest.is_empty() {
                out.push(rest.into());
            }
            continue;
        }
        if re!(r"^orig(in[aá]l)?\.?\s*(od\s+\S+)?\s*$", "iu").test(&t) {
            continue;
        }
        if re!(r"^(t[oó]nina|ladenie|key|tuning)\s*:", "iu").test(&t) {
            continue;
        }
        // "iná verzia: E C#m F#7" keeps the chords, drops the note
        if let Some(v) = re!(r"^(in[aá]|alternat[ií]vn[aá])\s+verzi[ae]\s*:\s*(.*)$", "iu").find(&t) {
            t = trim(v.get(2)).to_string();
            if !t.is_empty() {
                out.push(t);
            }
            continue;
        }
        out.push(line.into());
    }
    (meta, out.join("\n"))
}

/// Does the title look like a broken piece of the source rather than a song's name?
pub fn title_looks_truncated(title: &str) -> bool {
    let t = trim(title);
    let n = t.chars().count();
    if re!(r"^(/:|:/|®|R:)", "u").test(t) {
        return true;
    }
    if n > 40 && t.contains(',') {
        return true;
    }
    if re!(&format!(r"{B0}(ladenie|tuning|capo){B1}"), "iu").test(t) {
        return true;
    }
    if n > 65 {
        return true;
    }
    // a fret diagram ("x02212", "320030") stuck before the real title
    if re!(&format!(r"{B0}x?[0-9]{{5,6}}"), "u").test(t) {
        return true;
    }
    if re!(r"\([x0-9-]{4,}\)", "u").test(t) {
        return true;
    }
    // two sentences stuck together on a long title
    if n > 25 && re!(r"\.\s+\p{Lu}", "u").test(t) {
        return true;
    }
    let toks: Vec<&str> = re!(r"[\s+]+", "u").split(t).into_iter().filter(|x| !x.is_empty()).collect();
    if toks.len() >= 2 {
        let chords = toks.iter().filter(|x| is_chord_token(x)).count();
        if chords >= 3 && chords as f64 / toks.len() as f64 >= 0.5 {
            return true;
        }
    }
    false
}

fn has_chord(p: &str) -> bool {
    p.split('\n').map(trim).any(|l| !l.is_empty() && is_chord_line(l))
}
fn enough(p: &str) -> bool {
    has_chord(p) || p.split('\n').map(trim).filter(|l| !l.is_empty()).count() >= 2
}

/// Splits a paste into songs. Boundaries: a line of --- or ===, a "# Title" line, two junk lines in a row, three blank lines.
pub fn split_songs(raw: &str) -> Vec<String> {
    // a model's answer may come in a code fence: its ``` lines are no part of any song
    let raw = raw.replace("\r\n", "\n").replace('\r', "\n");
    let raw: String = raw.split('\n').filter(|l| !re!(r"^\s*```").test(l)).collect::<Vec<_>>().join("\n");
    let mut parts: Vec<String> = vec![];
    if re!(r"^\s*[-=*_]{3,}\s*$", "m").test(&raw) {
        for p in re!(r"^\s*[-=*_]{3,}\s*$", "m").split(&raw) {
            for q in re!(r"\n(?=[ \t]*#\s+\S)").split(trim(p)) {
                parts.push(q.to_string());
            }
        }
    } else {
        let mut segs: Vec<String> = vec![];
        let mut cur: Vec<&str> = vec![];
        let mut pending_title = String::new();
        let mut junk_run = 0;
        let flush = |cur: &mut Vec<&str>, pending: &mut String, segs: &mut Vec<String>| {
            let body = trim(&cur.join("\n")).to_string();
            cur.clear();
            // a piece with no chord line and under two lines is leftover junk; a pending title waits for the next song
            if body.is_empty() || !enough(&body) {
                return;
            }
            let head = if pending.is_empty() { String::new() } else { format!("# {pending}\n") };
            segs.push(head + &body);
            pending.clear();
        };
        for line in raw.split('\n') {
            // a capo line is junk for the formatter, but here it still belongs to the song
            if is_junk_line(line) && !re!(r"^\s*capo\s+\d+\s*$", "i").test(line) {
                junk_run += 1;
                if junk_run == 2 {
                    flush(&mut cur, &mut pending_title, &mut segs);
                }
                continue;
            }
            junk_run = 0;
            if let Some(h) = re!(r"^\s*#\s+(\S.*)$").find(line) {
                flush(&mut cur, &mut pending_title, &mut segs);
                pending_title = trim(h.get(1)).to_string();
                continue;
            }
            cur.push(line);
        }
        flush(&mut cur, &mut pending_title, &mut segs);
        for p in segs {
            for q in re!(r"\n[ \t]*\n[ \t]*\n[ \t]*\n+").split(&p) {
                parts.push(q.to_string());
            }
        }
    }
    parts.into_iter().map(|p| trim(&p).to_string()).filter(|p| !p.is_empty() && enough(p)).collect()
}

/// A line about the music (capo, key, tempo), not a title or an artist.
pub fn is_meta_line(line: &str) -> bool {
    let t = trim(line);
    if t.is_empty() {
        return false;
    }
    re!(r"^(capo|kapo)(?![\p{L}\p{N}_])", "iu").test(t)
        || re!(r"(?<![\p{L}\p{N}_])capo\s+([ivxlcdm]+|\d+)(?![\p{L}\p{N}_])", "iu").test(t)
        || re!(r"^(t[oó]nina|key|ladenie|tuning|tempo|rytmus|rhythm|bpm|orig(in[aá]l)?|kapod[aá]ster)(?![\p{L}\p{N}_])", "iu").test(t)
}

/// A line that must not be taken for the artist: capo, a section, chords with commas, a tag, a category.
fn bad_artist_line(line: &str, known_tags: &[String]) -> bool {
    let t = trim(line);
    if t.is_empty() || is_meta_line(t) || line_starts_section(t) {
        return true;
    }
    if is_chord_line(trim(&re!(r"[,\-–—]+", "gu").sub(t, " "))) {
        return true;
    }
    if known_tags.iter().any(|k| k == &t.to_lowercase()) {
        return true;
    }
    // a labelled line ("Autor: …", "Hudba a text: …", "Rytmus: …") says who wrote it or how it goes, not who sings it
    if re!(r"^[\p{L} ]{2,25}:", "u").test(t) {
        return true;
    }
    re!(r"^(ľudov|ludov|folk|tradi|duchovn|vianočn|adventn)", "iu").test(t)
}

pub struct UploadMeta {
    pub title: String,
    pub artist: String,
    pub body: String,
}

/// Title and artist from the head of one song; the rest is its body. A song is never dropped for no title.
pub fn extract_upload_meta(chunk: &str, known_tags: &[String]) -> UploadMeta {
    let lines: Vec<&str> = chunk.split('\n').collect();
    let mut title = String::new();
    let mut artist = String::new();
    let mut i = 0;
    while i < lines.len() && trim(lines[i]).is_empty() {
        i += 1;
    }
    while i < lines.len() && is_meta_line(lines[i]) {
        i += 1;
    }
    while i < lines.len() && trim(lines[i]).is_empty() {
        i += 1;
    }
    let first_line = if i < lines.len() { trim(lines[i]).to_string() } else { String::new() };
    let is_section = re!(r"^(\[|\d+\.|R:|®|Ref|Verse|Chorus|Bridge|Intro)", "iu").test(&first_line) || is_pure_marker(&first_line);
    if !first_line.is_empty() && !is_chord_line(lines[i]) && !is_section {
        let first = re!(r"^#\s+").sub(&first_line, "");
        if first.contains(" - ") {
            (title, artist) = split_title_artist(&first, false);
        } else {
            title = first;
        }
        i += 1;
        if artist.is_empty() && i < lines.len() {
            let second = trim(lines[i]).to_string();
            let (_, probe) = strip_song_meta(&second);
            if !second.is_empty()
                && second.chars().count() < 40
                && !bad_artist_line(&second, known_tags)
                && !bad_artist_line(&probe, known_tags)
                && !re!(r"^(\d+\.|R:|®|\[)", "u").test(&second)
                && !is_pure_marker(&second)
            {
                artist = second;
                i += 1;
            }
        }
    }
    let body = trim(&lines[i.min(lines.len())..].join("\n")).to_string();
    if title.is_empty() {
        for l in body.split('\n') {
            let t = trim(l);
            if t.is_empty() || is_chord_line(l) || is_pure_marker(t) || is_meta_line(t) {
                continue;
            }
            title = re!(r"^\s*(\d+\.|R:|®:?)\s*", "u").sub(t, "");
            break;
        }
    }
    UploadMeta { title: trim(&title).to_string(), artist: trim(&artist).to_string(), body }
}

#[derive(Default, Debug, PartialEq)]
pub struct Fields {
    pub tags: Vec<String>,
    pub artist: String,
    pub youtube: String,
    pub abc: String,
    pub category: String,
    pub source: String,
}

/// Takes out of one song the lines the import reads as fields: "Tagy: a, b", "Interpret: …", "Kategória: …", "Zdroj: …",
/// "YouTube: <link>" and notes in ABC, from a line "X:" (or "Noty:" above it) to the first blank line.
pub fn take_fields(chunk: &str) -> (Fields, String) {
    let mut f = Fields::default();
    let mut out: Vec<&str> = vec![];
    let lines: Vec<&str> = chunk.split('\n').collect();
    let mut i = 0;
    while i < lines.len() {
        let t = trim(lines[i]);
        if let Some(m) = re!(r"^(?:tagy|tags|štítky)\s*:\s*(.*)$", "iu").find(t) {
            f.tags.extend(re!(r"[,;]").split(m.get(1)).into_iter().map(trim).filter(|x| !x.is_empty()).map(str::to_string));
        } else if let Some(m) = re!(r"^interpret\s*:\s*(.+)$", "iu").find(t) {
            if f.artist.is_empty() {
                f.artist = trim(m.get(1)).into();
            }
        } else if let Some(m) = re!(r"^(?:kateg[oó]ria|category)\s*:\s*(.+)$", "iu").find(t) {
            if f.category.is_empty() {
                f.category = trim(m.get(1)).into();
            }
        } else if let Some(m) = re!(r"^(?:zdroj|source)\s*:\s*(.+)$", "iu").find(t) {
            if f.source.is_empty() {
                f.source = trim(m.get(1)).into();
            }
        } else if let Some(m) = re!(r"^(?:youtube|video)\s*:\s*(\S+)$", "iu").find(t) {
            if f.youtube.is_empty() {
                f.youtube = m.get(1).into();
            }
        } else if re!(r"^X:\s*\d*$").test(t) || (re!(r"^(?:noty|notes)\s*:?$", "iu").test(t) && re!(r"^X:").test(trim(lines.get(i + 1).copied().unwrap_or("")))) {
            if !t.starts_with("X:") {
                i += 1;
            }
            let mut tune: Vec<&str> = vec![];
            while i < lines.len() && !trim(lines[i]).is_empty() {
                tune.push(trim(lines[i]));
                i += 1;
            }
            if f.abc.is_empty() {
                f.abc = tune.join("\n");
            }
        } else {
            out.push(lines[i]);
        }
        i += 1;
    }
    (f, out.join("\n"))
}

/// A strict candidate for the title of a second song inside one piece of a paste.
fn looks_like_embedded_title(line: &str) -> bool {
    let t = trim(line);
    let n = t.chars().count();
    if !(5..=45).contains(&n) || re!(r"[.,;!?:]$", "u").test(t) || is_chord_line(t) {
        return false;
    }
    if re!(&format!(r"^(intro|outro|bridge|solo|coda|verse|chorus|riff|interlude|middle|song|end|medzihra|predohra|dohra|refr[eé]n|slohy?|sloka|instrumental){B1}"), "iu").test(t) {
        return false;
    }
    let toks: Vec<&str> = t.split(js::is_space).filter(|x| !x.is_empty()).collect();
    if toks.is_empty() || toks.len() > 5 {
        return false;
    }
    let (mut caps, mut words) = (0, 0);
    for tok in toks {
        let f = tok.chars().next().unwrap();
        let s = f.to_string();
        if s.to_lowercase() == s.to_uppercase() {
            continue;
        }
        words += 1;
        if s.to_uppercase() == s {
            caps += 1;
        }
    }
    words > 0 && caps as f64 / words as f64 >= 0.8
}

/// Cuts a piece where a Title Case line inside it is the title of a song the songbook already has.
pub fn split_known_titles(chunks: &[String], known_titles: &[String]) -> Vec<String> {
    let known: HashSet<String> = known_titles.iter().map(|t| tokens(t).join(" ")).filter(|k| !k.is_empty()).collect();
    let mut out = vec![];
    for chunk in chunks {
        let chunk = chunk.replace("\r\n", "\n").replace('\r', "\n");
        let lines: Vec<&str> = chunk.split('\n').collect();
        let total = lines.len();
        let first = re!(r"^#\s+").sub(trim(lines.iter().find(|l| !trim(l).is_empty()).copied().unwrap_or("")), "");
        let first_key = tokens(&first).join(" ");
        let mut cuts: Vec<usize> = vec![];
        let start = 6.max((total as f64 * 0.25).floor() as usize);
        let mut i = start;
        while i + 3 < total {
            let prev_blank = trim(if i >= 1 { lines[i - 1] } else { "" }).is_empty();
            if prev_blank && looks_like_embedded_title(lines[i]) {
                let key = tokens(trim(lines[i])).join(" ");
                if !key.is_empty() && key != first_key && known.contains(&key) {
                    cuts.push(i);
                }
            }
            i += 1;
        }
        if cuts.is_empty() {
            out.push(trim(&chunk).to_string());
            continue;
        }
        let mut bounds = vec![0];
        bounds.extend(cuts);
        bounds.push(total);
        for p in 0..bounds.len() - 1 {
            let (from, to) = (bounds[p], bounds[p + 1]);
            let piece = if p == 0 {
                trim(&lines[from..to].join("\n")).to_string()
            } else {
                format!("# {}\n{}", trim(lines[from]), trim(&lines[from + 1..to].join("\n")))
            };
            if !trim(&piece).is_empty() {
                out.push(piece);
            }
        }
    }
    out
}


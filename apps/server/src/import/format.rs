//! The songbook's own style, applied to the output of every import source (php/import/formatter.php on the old site).
//! Verses are numbered only when they repeat, the chorus "®: " at the start of its first line and later just "®" under the
//! stanza, a repeated verse alike, other marks on a line of their own, a repeated verse or chorus written once, long
//! melismas cut to three letters, intro chords without commas.
use std::collections::HashSet;

use crate::import::chords::{is_chord_line, is_chord_token, normalize_output};
use crate::import::php::{ltrim, rtrim, strlen, trim};
use crate::js;
use crate::re;

const JUNK_WORDS: &str = r"ATTENTION:|Worked out on request|If you like my|don't hesitate|Here is the list|Do you mind your avatar|STARS it deserves|add favorite|per-?page=\d+";
const COUNT_IN: &str = r"^(one|two|three|four|jeden|dva|tri|štyri)[\s,!]+((one|two|three|four|jeden|dva|tri|štyri)[\s,!]+){2,}";

/// A line an uploader left in (URL, ATTENTION, asking for stars, a count-in).
pub fn is_junk_line(line: &str) -> bool {
    let t = trim(line);
    if t.is_empty() {
        return false;
    }
    re!(r"^https?://", "i").test(t)
        || re!(r"^capo\s+\d+$", "i").test(t)
        || re!(r"^\(orig(inal)?\.?\s+in\s+[A-H][#b]?m?\)$", "i").test(t)
        || re!(r"\(youtube starts", "i").test(t)
        || re!(JUNK_WORDS, "iu").test(t)
        || re!(COUNT_IN, "iu").test(t)
}

/// "| 1 2 3 4 |" → None (dropped); "| CM7 | GM7 |" → "CM7  GM7"; any other line as it is.
fn grid_to_chords(line: &str) -> Option<String> {
    let t = trim(line);
    if t.is_empty() || !t.contains('|') {
        return Some(line.into());
    }
    if t.matches('|').count() < 2 {
        return Some(line.into());
    }
    let inner = t.trim_matches(|c| c == '|' || c == ' ');
    if re!(r"^[\d\s|]+$").test(inner) {
        return None;
    }
    let mut chords: Vec<&str> = vec![];
    for raw in inner.split('|').map(trim) {
        if raw.is_empty() {
            continue;
        }
        let tok = raw.trim_end_matches('*');
        if !is_chord_token(tok) {
            return Some(line.into());
        }
        if chords.last() != Some(&tok) {
            chords.push(tok);
        }
    }
    if chords.is_empty() { None } else { Some(chords.join("  ")) }
}

fn strip_junk(lines: &[&str]) -> Vec<String> {
    let mut out: Vec<String> = vec![];
    for line in lines {
        if is_junk_line(line) {
            continue;
        }
        // a fingering ("Cdim" and "= xx2323" under it) is no part of the song
        if re!(r"^\s*=\s*[x\d]{6}\s*$", "i").test(line) {
            if out.last().is_some_and(|l| is_chord_line(l)) {
                out.pop();
            }
            continue;
        }
        let Some(g) = grid_to_chords(line) else { continue };
        // a reference mark belongs on a line of its own, even when a hand fix left it after the text
        match re!(r"^(.*\S)\s+(®|R\.)$", "u").find(&g) {
            Some(m) if !is_chord_line(&g) => {
                out.push(m.get(1).into());
                out.push(m.get(2).into());
            }
            _ => out.push(g),
        }
    }
    out
}

// every mark ends with : . ) or ], so it may stand without a space after it
const MARKER: &str = r"(®:?|\(r\)|R[.:]|Ref\.?:|\d+\.|B[.:]|\[[^\]?]+\]|(?:intro|chorus|verse|sloka|refr[eé]n|bridge|solo|outro|medzihra|mezihra|predohra|dohra)\s*:)";
const SECTION_WORD: &str = r"^(Medzihra|Mezihra|Intro|Predohra|Dohra|Solo|Coda|Outro|Bridge|Break|Chorus|Pre[- ]?Chorus|End[- ]?Chorus|Instrumental|Interlude|Refr[eé]n|Ref\.?|Verse(\s*\d+)?|Sloka(\s*\d+)?)$";

/// Is the line a section mark and nothing else ("R:", "2.", "[Chorus]", "Medzihra")?
pub fn is_pure_marker(line: &str) -> bool {
    let t = trim(line);
    if t.is_empty() {
        return false;
    }
    re!(SECTION_WORD, "iu").test(t) || re!(&format!("^{MARKER}$"), "iu").test(t)
}

/// Does a section start on this line?
pub fn line_starts_section(line: &str) -> bool {
    if is_chord_line(line) {
        return false;
    }
    if is_pure_marker(trim(line)) {
        return true;
    }
    re!(&format!(r"^\s*{MARKER}"), "iu").test(line)
}

/// A blank line before every mark that starts a section in the middle of a block.
fn presplit(lines: Vec<String>) -> Vec<String> {
    let mut res: Vec<String> = vec![];
    for line in lines {
        if !trim(&line).is_empty() && line_starts_section(&line) {
            // a mark inline on a lyric line takes the chord line over it along; a mark alone does not take the intro
            let inline = !is_pure_marker(trim(&line));
            if inline && res.last().is_some_and(|l| is_chord_line(l)) {
                let chord = res.pop().unwrap();
                if res.last().is_some_and(|l| !trim(l).is_empty()) {
                    res.push(String::new());
                }
                res.push(chord);
            } else if res.last().is_some_and(|l| !trim(l).is_empty()) {
                res.push(String::new());
            }
        }
        res.push(line);
    }
    res
}

#[derive(Clone, Copy, PartialEq, Debug)]
enum Section {
    None,
    Verse,
    Chorus,
    Bridge,
    Interlude,
    Instrumental,
    Strip,
    Other,
}

/// What kind of section a mark opens. Break is not a bridge; Pre-Chorus is no chorus.
fn section_type(marker: &str) -> Section {
    let m = trim(marker).trim_matches(|c| "[]: \t".contains(c));
    if m.is_empty() {
        return Section::None;
    }
    if re!(r"^\d+\.?$").test(m) || re!(r"^(verse|sloka)\s*\d*$", "iu").test(m) {
        return Section::Verse;
    }
    if re!(r"^(pre|end)[- ]?(chorus|refr)", "iu").test(m) {
        return Section::Strip;
    }
    if re!(r"(®|\(r\)|^r\.?$|^ref\.?$|refr|chorus)", "iu").test(m) {
        return Section::Chorus;
    }
    if re!(r"^break(?![\p{L}\p{N}_])", "iu").test(m) {
        return Section::Strip;
    }
    if re!(r"^(b\.?|bridge|most)$", "iu").test(m) {
        return Section::Bridge;
    }
    if re!(r"(medzihra|mezihra|interlude)", "iu").test(m) {
        return Section::Interlude;
    }
    if re!(r"(solo|predohra|dohra|outro|coda|instrumental|intro|úvod|link)", "iu").test(m) {
        return Section::Instrumental;
    }
    Section::Other
}

/// The block's mark (a line of its own, or a prefix of its first lyric line) and its lines without it.
fn extract_block_marker(block: Vec<String>) -> (String, Vec<String>) {
    if block.is_empty() {
        return (String::new(), block);
    }
    let first = trim(&block[0]).to_string();
    if is_pure_marker(&first) {
        return (first, block[1..].to_vec());
    }
    let mut block = block;
    for idx in 0..block.len() {
        let line = block[idx].clone();
        if is_chord_line(&line) {
            continue;
        }
        if let Some(mm) = re!(&format!(r"^(\s*){MARKER}(\s*)"), "iu").find(&line) {
            let marker = trim(mm.get(2)).to_string();
            let prefix = mm.get(0).chars().count();
            let rest: String = line.chars().skip(prefix).collect();
            if idx > 0 && is_chord_line(&block[idx - 1]) {
                // the mark leaves the lyric line, and the chord line over it moves left as far
                block[idx] = rest;
                let prev = block[idx - 1].clone();
                let cut = prev.chars().take(prefix).take_while(|c| *c == ' ').count();
                block[idx - 1] = prev.chars().skip(cut).collect();
            } else {
                block[idx] = ltrim(&rest).to_string();
            }
            return (marker, block);
        }
        break;
    }
    (String::new(), block)
}

/// Chords alone on a line (intro, interlude): no commas or dashes, the same chord twice in a row once.
fn declutter_chord_line(line: &str) -> String {
    let mut out: Vec<String> = vec![];
    for tok in trim(&line.replace(',', " ")).split(js::is_space).filter(|t| !t.is_empty()) {
        if tok == "-" || tok == "–" || tok == "—" {
            continue;
        }
        if out.last().map(String::as_str) == Some(tok) {
            continue;
        }
        out.push(tok.into());
    }
    out.join("  ")
}

fn fold(s: &str) -> String {
    s.chars()
        .map(|c| match c {
            'á' | 'ä' => 'a',
            'č' => 'c',
            'ď' => 'd',
            'é' | 'ě' => 'e',
            'í' => 'i',
            'ľ' | 'ĺ' => 'l',
            'ň' => 'n',
            'ó' | 'ô' => 'o',
            'ŕ' | 'ř' => 'r',
            'š' => 's',
            'ť' => 't',
            'ú' | 'ů' => 'u',
            'ý' => 'y',
            'ž' => 'z',
            c => c,
        })
        .collect()
}

/// The bare words of a verse, to find verses that repeat.
fn verse_signature(lines: &[String], fold_diacritics: bool) -> String {
    let parts: Vec<&str> = lines.iter().filter(|l| !trim(l).is_empty() && !is_chord_line(l)).map(String::as_str).collect();
    let mut s = parts.join(" ").to_lowercase();
    if fold_diacritics {
        s = fold(&s);
    }
    re!(r"[^\p{L}\p{N}]+", "gu").sub(&s, "")
}

fn repeat_signs() -> &'static js::Re {
    re!(r"\/:|:\/|(?<![\p{L}\p{N}_])\d+x(?![\p{L}\p{N}_])", "gu")
}

fn block_words(lines: &[String]) -> Vec<String> {
    let text: Vec<String> = lines.iter().filter(|l| !trim(l).is_empty() && !is_chord_line(l)).map(|l| repeat_signs().sub(l, " ")).collect();
    let folded = fold(&text.join(" ").to_lowercase());
    folded.split(|c: char| !(js::is_letter(c) || js::is_number(c))).filter(|w| !w.is_empty()).map(str::to_string).collect()
}

/// All chords of a block in order, so a repeated chorus with changed, reordered or added chords stays intact.
fn block_chords(lines: &[String]) -> Vec<String> {
    let mut out = vec![];
    for l in lines {
        if !is_chord_line(l) {
            continue;
        }
        for t in trim(l).split(js::is_space) {
            if re!(r"^\(?[A-H]", "u").test(t) {
                out.push(t.to_string());
            }
        }
    }
    out
}

type Words = (Vec<String>, Vec<String>, usize);

/// Does block a repeat the earlier block b? A repeat may change a word, add /: :/ or a repeated line, or be part of the
/// chorus, but never when it carries chords that differ from b. exact: the text is copied word by word, so a changed
/// word is another text.
fn block_repeats((wa, ca, na): &Words, (wb, cb, _): &Words, exact: bool) -> bool {
    if !ca.is_empty() && (cb.is_empty() || ca.join(" ") != cb.join(" ")) {
        return false;
    }
    if wa == wb {
        return true;
    }
    if wa.len() < 4 || wb.len() < 4 {
        return false;
    }
    fn pairs(w: &[String]) -> HashSet<(&str, &str)> {
        w.windows(2).map(|p| (&*p[0], &*p[1])).collect()
    }
    let (pa, pb) = (pairs(wa), pairs(wb));
    if *na < 2 && (pa.len() as f64) < 0.6 * pb.len() as f64 {
        return false;
    }
    if (pa.intersection(&pb).count() as f64) < 0.8 * pa.len() as f64 {
        return false;
    }
    let (ua, ub): (HashSet<&String>, HashSet<&String>) = (wa.iter().collect(), wb.iter().collect());
    let missing = ua.difference(&ub).count();
    missing <= if exact { 0 } else { 1.max(ua.len() / 15) }
}

/// A run of more than three same letters cut to three; the chord line over it loses the spaces under the cut.
fn collapse_melisma(lyric: &str, chord: Option<&str>) -> (String, Option<String>) {
    if !re!(r"(.)\1{3,}", "u").test(lyric) {
        return (lyric.into(), chord.map(str::to_string));
    }
    let mut ly: Vec<char> = lyric.chars().collect();
    let mut ch: Option<Vec<char>> = chord.map(|c| c.chars().collect());
    let mut runs: Vec<(usize, usize)> = vec![];
    let mut i = 0;
    while i < ly.len() {
        let mut j = i;
        while j + 1 < ly.len() && ly[j + 1] == ly[i] {
            j += 1;
        }
        let n = j - i + 1;
        if n > 3 && !trim(&ly[i].to_string()).is_empty() {
            runs.push((i, n));
        }
        i = j + 1;
    }
    for (start, n) in runs.into_iter().rev() {
        let from = start + 3;
        ly.drain(from..from + n - 3);
        if let Some(c) = ch.as_mut() {
            let to = (from + n - 3).min(c.len());
            if from < c.len() && c[from..to].iter().all(|x| trim(&x.to_string()).is_empty()) {
                c.drain(from..to);
            }
        }
    }
    (ly.iter().collect(), ch.map(|c| rtrim(&c.iter().collect::<String>()).to_string()))
}

fn lead(s: &str) -> usize {
    strlen(s) - strlen(s.trim_start_matches(' '))
}
/// PHP's substr($s, $n): drops n bytes, which here are always leading spaces.
fn drop_bytes(s: &str, n: usize) -> String {
    String::from_utf8_lossy(&s.as_bytes()[n.min(s.len())..]).into_owned()
}

fn process_block_lines(lines: &[String]) -> Vec<String> {
    let mut out: Vec<String> = vec![];
    let mut i = 0;
    while i < lines.len() {
        let line = &lines[i];
        if is_chord_line(line) {
            match lines.get(i + 1) {
                Some(next) if !trim(next).is_empty() && !is_chord_line(next) => {
                    // a chord line with its lyric: melisma, then both move left together
                    let (ly, chord) = collapse_melisma(next, Some(line));
                    let ch = chord.unwrap();
                    let d = lead(&ch).min(lead(&ly));
                    let ch2 = rtrim(&drop_bytes(&ch, d)).to_string();
                    let mut ly2 = rtrim(&drop_bytes(&ly, d)).to_string();
                    // a chord at the start and the lyric indented after it (tab sites): the lyric goes to column 0
                    let ll = lead(&ly2);
                    if ll > 0 && strlen(&ch2) <= ll {
                        ly2 = drop_bytes(&ly2, ll);
                    }
                    out.push(ch2);
                    out.push(ly2);
                    i += 1;
                }
                _ => out.push(declutter_chord_line(line)),
            }
        } else {
            let (ly, _) = collapse_melisma(line, None);
            out.push(rtrim(&ly).trim_start_matches(' ').to_string());
        }
        i += 1;
    }
    out
}

struct Parsed {
    marker_raw: String,
    lines: Vec<String>,
    kind: Section,
    sig: String,
    sig_fold: String,
    verse_candidate: bool,
    lyric_lines: usize,
    lyric: bool,
    words: Words,
}

fn format_once(content: &str, exact: bool) -> String {
    let norm = content.replace("\r\n", "\n").replace('\r', "\n");
    let raw: Vec<&str> = norm.split('\n').collect::<Vec<_>>();
    let stripped = strip_junk(&raw);
    let raw = presplit(stripped);

    let mut blocks: Vec<Vec<String>> = vec![];
    let mut cur: Vec<String> = vec![];
    for l in raw {
        if trim(&l).is_empty() {
            if !cur.is_empty() {
                blocks.push(std::mem::take(&mut cur));
            }
        } else {
            cur.push(l);
        }
    }
    if !cur.is_empty() {
        blocks.push(cur);
    }

    // exports often put a blank line between a mark alone and its text: the mark joins the next block
    let mut joined: Vec<Vec<String>> = vec![];
    let mut i = 0;
    while i < blocks.len() {
        let only = if blocks[i].len() == 1 { trim(&blocks[i][0]).to_string() } else { String::new() };
        let opens = !only.is_empty() && (only.ends_with(':') || only.starts_with('['));
        if opens && is_pure_marker(&only) && i + 1 < blocks.len() && !line_starts_section(&blocks[i + 1][0]) {
            let mut b = blocks[i].clone();
            b.extend(blocks[i + 1].clone());
            joined.push(b);
            i += 2;
        } else {
            joined.push(blocks[i].clone());
            i += 1;
        }
    }
    let blocks = joined;

    let mut parsed: Vec<Parsed> = blocks
        .into_iter()
        .map(|block| {
            let (marker_raw, lines) = extract_block_marker(block);
            let mut kind = section_type(&marker_raw);
            let all_chords = !lines.is_empty() && lines.iter().all(|l| trim(l).is_empty() || is_chord_line(l));
            if kind == Section::None && all_chords {
                kind = Section::Instrumental;
            }
            let lyric_lines = lines.iter().filter(|l| !trim(l).is_empty() && !is_chord_line(l)).count();
            let sig = verse_signature(&lines, false);
            let verse_candidate = !sig.is_empty() && !matches!(kind, Section::Chorus | Section::Bridge | Section::Interlude) && !all_chords && (kind == Section::Verse || lyric_lines >= 2);
            Parsed { sig_fold: verse_signature(&lines, true), marker_raw, lines, kind, sig, lyric_lines, verse_candidate, lyric: false, words: (vec![], vec![], 0) }
        })
        .collect();

    // a repeat (also with a small change or only part of the text) takes the key of the earlier block
    let mut ref_nums: Vec<i64> = vec![];
    for i in 0..parsed.len() {
        let p = &mut parsed[i];
        p.lyric = !p.sig.is_empty() && p.kind != Section::Bridge && p.kind != Section::Interlude;
        p.words = if p.lyric { (block_words(&p.lines), block_chords(&p.lines), p.lyric_lines) } else { (vec![], vec![], 0) };
        if let Some(r) = re!(r"^(\d+)\.?$").find(&p.marker_raw) {
            if p.kind == Section::Verse && p.sig.is_empty() {
                ref_nums.push(r.get(1).parse().unwrap_or(0));
            }
        }
        if !p.lyric {
            continue;
        }
        // the same words in another key stay apart: only words and chords together give a shared key
        p.sig_fold = format!("{}:{i}", p.sig_fold);
    }
    for i in 0..parsed.len() {
        if !parsed[i].lyric {
            continue;
        }
        for j in 0..i {
            if parsed[j].lyric && block_repeats(&parsed[i].words, &parsed[j].words, exact) {
                parsed[i].sig_fold = parsed[j].sig_fold.clone();
                break;
            }
        }
    }

    // a song with no marked parts: the one part that comes back is almost certainly the chorus
    let mut has_chorus = false;
    let mut groups: Vec<(String, usize)> = vec![];
    for p in &parsed {
        if p.kind == Section::Chorus || (p.lyric && !p.marker_raw.is_empty()) {
            has_chorus = true;
        }
        if p.lyric && p.kind == Section::None {
            match groups.iter_mut().find(|g| g.0 == p.sig_fold) {
                Some(g) => g.1 += 1,
                None => groups.push((p.sig_fold.clone(), 1)),
            }
        }
    }
    if !has_chorus && groups.iter().filter(|g| g.1 >= 2).count() == 1 {
        let max = groups.iter().map(|g| g.1).max().unwrap();
        let chorus_key = groups.iter().find(|g| g.1 == max).unwrap().0.clone();
        for p in parsed.iter_mut() {
            if p.lyric && p.kind == Section::None && p.sig_fold == chorus_key {
                p.kind = Section::Chorus;
            }
        }
    }

    // verses get numbers in order of first appearance, shown only for those that repeat
    let mut sig_count: Vec<(String, usize)> = vec![];
    let mut sig_ord: Vec<(String, usize)> = vec![];
    let mut ord = 0;
    for p in &parsed {
        if !p.verse_candidate || p.kind == Section::Chorus {
            continue;
        }
        bump(&mut sig_count, &p.sig_fold);
        if !sig_ord.iter().any(|x| x.0 == p.sig_fold) {
            ord += 1;
            sig_ord.push((p.sig_fold.clone(), ord));
        }
    }
    let sig_num: Vec<(String, usize)> = sig_ord
        .iter()
        .filter(|(sig, n)| sig_count.iter().find(|c| c.0 == *sig).map_or(0, |c| c.1) >= 2 || ref_nums.contains(&(*n as i64)))
        .cloned()
        .collect();
    let num_of = |sig: &str| sig_num.iter().find(|x| x.0 == sig).map(|x| x.1);

    let mut out: Vec<String> = vec![];
    let mut chorus_seen: Vec<String> = vec![];
    let mut verse_seen: Vec<String> = vec![];
    for p in &parsed {
        let implicit_chorus = p.lyric && p.kind != Section::Chorus && chorus_seen.contains(&p.sig_fold);
        let mut marker: Option<String> = match p.kind {
            Section::Verse => {
                if p.sig.is_empty() {
                    Some(format!("{}.", p.marker_raw.trim_end_matches('.')))
                } else {
                    num_of(&p.sig_fold).map(|n| format!("{n}."))
                }
            }
            Section::Chorus => Some(if p.sig_fold.is_empty() || chorus_seen.contains(&p.sig_fold) { "®".into() } else { "®:".into() }),
            Section::Bridge => Some("B:".into()),
            Section::Interlude => Some("Medzihra".into()),
            // a named intro or outro of chords keeps its name; one with words is a verse or the chorus sung again
            Section::Instrumental if p.sig.is_empty() => {
                let m = p.marker_raw.as_str();
                if re!(r"predohra|intro|úvod", "iu").test(m) {
                    Some("Predohra".into())
                } else if re!(r"dohra|outro|coda", "iu").test(m) {
                    Some("Dohra".into())
                } else if re!(r"solo", "iu").test(m) {
                    Some("Solo".into())
                } else {
                    None
                }
            }
            Section::Other if !p.marker_raw.is_empty() => Some(p.marker_raw.clone()),
            _ => None,
        };
        if implicit_chorus {
            marker = Some("®".into());
        }

        // a verse sung again is only its number, as the chorus is only ®
        let mut drop = implicit_chorus;
        if p.verse_candidate && p.kind != Section::Chorus && !implicit_chorus {
            if verse_seen.contains(&p.sig_fold) {
                drop = true;
            }
            verse_seen.push(p.sig_fold.clone());
            if marker.is_none() {
                if let Some(n) = num_of(&p.sig_fold) {
                    marker = Some(format!("{n}."));
                }
            }
        }
        if p.kind == Section::Chorus {
            if p.sig_fold.is_empty() || chorus_seen.contains(&p.sig_fold) {
                drop = true;
            } else {
                chorus_seen.push(p.sig_fold.clone());
            }
        }

        let mut body = if drop { vec![] } else { process_block_lines(&p.lines) };
        if let Some(m) = marker.clone() {
            if re!(r"^(®:?|\d+\.)$", "u").test(&m) {
                if body.is_empty() {
                    // "®" or "1." sung again stands right under the stanza before it
                    if out.last().is_some_and(|l| l.is_empty()) {
                        out.pop();
                    }
                    out.push(m.trim_end_matches(':').to_string());
                    out.push(String::new());
                    continue;
                }
                // "®:" and "1." open their first sung line; the chord line over it moves right as far
                let at: Option<usize> = if !is_chord_line(&body[0]) {
                    Some(0)
                } else if body.len() > 1 && !is_chord_line(&body[1]) {
                    Some(1)
                } else {
                    None
                };
                if let Some(at) = at {
                    body[at] = format!("{m} {}", body[at]);
                    if at == 1 {
                        body[0] = format!("{} {}", " ".repeat(m.chars().count()), body[0]);
                    }
                    marker = None;
                }
            }
        }
        if let Some(m) = marker {
            out.push(m);
        }
        out.extend(body);
        out.push(String::new());
    }
    normalize_output(&out.join("\n"))
}

fn bump(v: &mut Vec<(String, usize)>, key: &str) {
    match v.iter_mut().find(|x| x.0 == key) {
        Some(x) => x.1 += 1,
        None => v.push((key.into(), 1)),
    }
}

/// Formats until the result is stable: some sources show a mark only after the first pass. exact: see block_repeats.
pub fn format_final(content: &str, exact: bool) -> Result<String, String> {
    let mut current = content.to_string();
    for _ in 0..8 {
        let next = format_once(&current, exact);
        if next == current {
            return Ok(next);
        }
        current = next;
    }
    Err("Formátovač sa neustálil po 8 priechodoch.".into())
}

//! What the TypeScript server took from JavaScript itself, so a ported function answers the same: strings counted in
//! UTF-16, `Number()`, `JSON.stringify`, regular expressions (the `regress` engine speaks ECMAScript), Slovak sorting, time.
use std::cmp::Ordering;
use std::time::{SystemTime, UNIX_EPOCH};

use serde_json::{Map, Value};
use unicode_normalization::UnicodeNormalization;
use unicode_properties::{GeneralCategoryGroup, UnicodeGeneralCategory};

use crate::re;

// ---- strings ----

/// The white space of `\s` and `trim()`.
pub fn is_space(c: char) -> bool {
    matches!(c, '\t'..='\r' | ' ' | '\u{a0}' | '\u{1680}' | '\u{2000}'..='\u{200a}' | '\u{2028}' | '\u{2029}' | '\u{202f}' | '\u{205f}' | '\u{3000}' | '\u{feff}')
}
pub fn trim(s: &str) -> &str {
    s.trim_matches(is_space)
}
pub fn trim_start(s: &str) -> &str {
    s.trim_start_matches(is_space)
}
pub fn trim_end(s: &str) -> &str {
    s.trim_end_matches(is_space)
}
/// `s.length`
pub fn len16(s: &str) -> usize {
    if s.is_ascii() { s.len() } else { s.chars().map(char::len_utf16).sum() }
}
/// `s.slice(from, to)` for indices from the start (`to` past the end is the end). Half of a surrogate pair is dropped.
pub fn slice16(s: &str, from: usize, to: usize) -> &str {
    if s.is_ascii() {
        let to = to.min(s.len());
        return if from >= to { "" } else { &s[from..to] };
    }
    let (mut at, mut start, mut end) = (0, s.len(), s.len());
    for (i, c) in s.char_indices() {
        if at >= from && start == s.len() {
            start = i;
        }
        if at + c.len_utf16() > to {
            end = i;
            break;
        }
        at += c.len_utf16();
    }
    if start >= end { "" } else { &s[start..end] }
}
/// `s.replace(/\s+/g, ' ').trim()`
pub fn one_line(s: &str) -> String {
    s.split(is_space).filter(|w| !w.is_empty()).collect::<Vec<_>>().join(" ")
}
pub fn nfd(s: &str) -> String {
    s.nfd().collect()
}
pub fn nfc(s: &str) -> String {
    s.nfc().collect()
}
pub fn nfkd(s: &str) -> String {
    s.nfkd().collect()
}
/// `\p{M}`
pub fn is_mark(c: char) -> bool {
    !c.is_ascii() && c.general_category_group() == GeneralCategoryGroup::Mark
}
/// `\p{L}`
pub fn is_letter(c: char) -> bool {
    if c.is_ascii() { c.is_ascii_alphabetic() } else { c.general_category_group() == GeneralCategoryGroup::Letter }
}
/// `\p{N}`
pub fn is_number(c: char) -> bool {
    if c.is_ascii() { c.is_ascii_digit() } else { c.general_category_group() == GeneralCategoryGroup::Number }
}
/// `s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()`
pub fn fold(s: &str) -> String {
    if s.is_ascii() {
        return s.to_ascii_lowercase();
    }
    s.nfd().filter(|c| !is_mark(*c)).collect::<String>().to_lowercase()
}
/// `encodeURIComponent`
pub fn encode_uri_component(s: &str) -> String {
    encode(s, b"-_.!~*'()")
}
/// `encodeURI`
pub fn encode_uri(s: &str) -> String {
    encode(s, b"-_.!~*'();/?:@&=+$,#")
}
fn encode(s: &str, keep: &[u8]) -> String {
    let mut out = String::with_capacity(s.len());
    for b in s.bytes() {
        if b.is_ascii_alphanumeric() || keep.contains(&b) {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}
/// `decodeURIComponent`; None where JavaScript throws.
pub fn decode_uri_component(s: &str) -> Option<String> {
    decode(s, b"")
}
/// `decodeURI`; None where JavaScript throws.
pub fn decode_uri(s: &str) -> Option<String> {
    decode(s, b";/?:@&=+$,#")
}
fn decode(s: &str, keep: &[u8]) -> Option<String> {
    if !s.contains('%') {
        return Some(s.to_string());
    }
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] != b'%' {
            out.push(b[i]);
            i += 1;
            continue;
        }
        let x = u8::from_str_radix(std::str::from_utf8(b.get(i + 1..i + 3)?).ok()?, 16).ok()?;
        if keep.contains(&x) { out.extend_from_slice(&b[i..i + 3]) } else { out.push(x) }
        i += 3;
    }
    String::from_utf8(out).ok()
}

// ---- numbers ----

/// `Number(text)`, NaN when it is not one.
pub fn number(s: &str) -> f64 {
    let t = trim(s);
    if t.is_empty() {
        return 0.0;
    }
    for (p, radix) in [("0x", 16), ("0X", 16), ("0b", 2), ("0B", 2), ("0o", 8), ("0O", 8)] {
        if let Some(d) = t.strip_prefix(p) {
            return if d.starts_with('+') { f64::NAN } else { u64::from_str_radix(d, radix).map_or(f64::NAN, |x| x as f64) };
        }
    }
    match t {
        "Infinity" | "+Infinity" => f64::INFINITY,
        "-Infinity" => f64::NEG_INFINITY,
        // Rust also reads "inf", "nan" and "infinity"
        _ if t.bytes().all(|b| matches!(b, b'0'..=b'9' | b'.' | b'e' | b'E' | b'+' | b'-')) => t.parse().unwrap_or(f64::NAN),
        _ => f64::NAN,
    }
}
/// `Number(text)` when it is a whole number (`Number.isInteger`).
pub fn integer(s: &str) -> Option<i64> {
    whole(number(s))
}
pub fn whole(n: f64) -> Option<i64> {
    (n.is_finite() && n.fract() == 0.0).then_some(n as i64)
}
/// `Number(x)` of a value from JSON; an object is NaN.
pub fn number_of(v: &Value) -> f64 {
    match v {
        Value::Null => 0.0,
        Value::Bool(b) => *b as u8 as f64,
        Value::Number(n) => n.as_f64().unwrap_or(f64::NAN),
        Value::String(s) => number(s),
        Value::Array(a) => match a.as_slice() {
            [] => 0.0,
            [x] => number(&text_of(x)),
            _ => f64::NAN,
        },
        Value::Object(_) => f64::NAN,
    }
}
/// `String(x)` of a value from JSON (`String(null)` is "null"; callers with `?? ''` check that first).
pub fn text_of(v: &Value) -> String {
    match v {
        Value::Null => "null".into(),
        Value::Bool(b) => b.to_string(),
        Value::Number(n) => n.as_f64().map_or_else(|| n.to_string(), show),
        Value::String(s) => s.clone(),
        Value::Array(a) => a.iter().map(|x| if x.is_null() { String::new() } else { text_of(x) }).collect::<Vec<_>>().join(","),
        Value::Object(_) => "[object Object]".into(),
    }
}
/// `!!x` of a value from JSON.
pub fn truthy(v: &Value) -> bool {
    match v {
        Value::Null => false,
        Value::Bool(b) => *b,
        Value::Number(n) => n.as_f64().is_some_and(|x| x != 0.0),
        Value::String(s) => !s.is_empty(),
        _ => true,
    }
}
/// A number as JSON has it from JavaScript: 3, not 3.0; NaN and Infinity are null.
pub fn num(n: f64) -> Value {
    if n.is_finite() && n.fract() == 0.0 && n.abs() < 9e15 { Value::from(n as i64) } else { Value::from(n) }
}
/// `String(number)`
pub fn show(n: f64) -> String {
    if n.is_nan() {
        "NaN".into()
    } else if n.is_infinite() {
        if n > 0.0 { "Infinity".into() } else { "-Infinity".into() }
    } else if n == 0.0 {
        "0".into()
    } else {
        format!("{n}")
    }
}

// ---- JSON ----

/// `JSON.parse`, with the keys of every object in the order JavaScript goes through them: whole numbers first, rising.
pub fn parse(text: &str) -> Option<Value> {
    let mut v = serde_json::from_str(text).or_else(|_| serde_json::from_str(&tame(text))).ok()?;
    settle(&mut v);
    Some(v)
}
/// `await request.json()`: bytes that are not UTF-8 become U+FFFD, a byte order mark is skipped.
pub fn parse_bytes(body: &[u8]) -> Option<Value> {
    let text = String::from_utf8_lossy(body);
    parse(text.strip_prefix('\u{feff}').unwrap_or(&text))
}
/// JSON that JavaScript takes and serde does not: half of an emoji (`\ud83d`) becomes U+FFFD, a number too large for
/// a double null, as `JSON.stringify` writes Infinity.
fn tame(text: &str) -> String {
    re!(r#""(?:[^"\\]|\\[\s\S])*"|-?\d[\d.eE+-]*"#)
        .replace_all(text, |m| {
            let token = &text[m.start()..m.end()];
            if !token.starts_with('"') {
                return if token.parse::<f64>().is_ok_and(f64::is_infinite) { "null".into() } else { token.into() };
            }
            re!(r"\\u[dD][89abAB][\da-fA-F]{2}\\u[dD][c-fC-F][\da-fA-F]{2}|\\u[dD][89a-fA-F][\da-fA-F]{2}|\\[\s\S]")
                .replace_all(token, |m| {
                    let e = &token[m.start()..m.end()];
                    if e.len() == 6 { "\\ufffd".into() } else { e.into() }
                })
        })
}
/// Puts a value into the shape JavaScript would hold: whole-number keys first and rising, 1.0 as 1.
pub fn settle(v: &mut Value) {
    match v {
        Value::Array(a) => a.iter_mut().for_each(settle),
        Value::Object(m) => {
            m.values_mut().for_each(settle);
            if m.keys().any(|k| index_key(k).is_some()) {
                let (mut ints, rest): (Vec<_>, Vec<_>) = std::mem::take(m).into_iter().partition(|(k, _)| index_key(k).is_some());
                ints.sort_by_key(|(k, _)| index_key(k));
                *m = ints.into_iter().chain(rest).collect();
            }
        }
        Value::Number(n) if n.is_f64() => *v = num(n.as_f64().unwrap()),
        _ => {}
    }
}
fn index_key(k: &str) -> Option<u32> {
    (k == "0" || (!k.is_empty() && !k.starts_with('0') && k.bytes().all(|b| b.is_ascii_digit()))).then(|| k.parse().ok()).flatten().filter(|n| *n != u32::MAX)
}
/// `JSON.stringify(value)`. A struct's own fields come as they are declared; leave out an `undefined` with
/// `#[serde(skip_serializing_if = "Option::is_none")]`.
pub fn stringify<T: serde::Serialize + ?Sized>(v: &T) -> String {
    serde_json::to_string(v).expect("json")
}
pub fn value<T: serde::Serialize>(v: T) -> Value {
    serde_json::to_value(v).expect("json")
}
/// An object from (key, value) pairs in this order.
pub fn object<const N: usize>(pairs: [(&str, Value); N]) -> Value {
    Value::Object(pairs.into_iter().map(|(k, v)| (k.to_string(), v)).collect::<Map<_, _>>())
}

// ---- sorting ----

thread_local! {
    static SK: icu_collator::CollatorBorrowed<'static> = collator(None, false);
    static SK_BASE: icu_collator::CollatorBorrowed<'static> = collator(Some(icu_collator::options::Strength::Primary), false);
    static SK_NUMERIC: icu_collator::CollatorBorrowed<'static> = collator(None, true);
}
fn collator(strength: Option<icu_collator::options::Strength>, numeric: bool) -> icu_collator::CollatorBorrowed<'static> {
    let mut p = icu_collator::CollatorPreferences::from(icu_locale_core::locale!("sk"));
    if numeric {
        p.numeric_ordering = Some(icu_collator::preferences::CollationNumericOrdering::True);
    }
    let mut o = icu_collator::options::CollatorOptions::default();
    o.strength = strength;
    icu_collator::Collator::try_new(p, o).expect("collator")
}
/// `a.localeCompare(b, 'sk')`
pub fn compare(a: &str, b: &str) -> Ordering {
    SK.with(|c| c.compare(a, b))
}
/// `a.localeCompare(b, 'sk', { sensitivity: 'base' })`
pub fn compare_base(a: &str, b: &str) -> Ordering {
    SK_BASE.with(|c| c.compare(a, b))
}
/// `a.localeCompare(b, 'sk', { numeric: true })`
pub fn compare_numeric(a: &str, b: &str) -> Ordering {
    SK_NUMERIC.with(|c| c.compare(a, b))
}

// ---- time ----

/// `Date.now()`
pub fn now_ms() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as i64)
}
/// Days since 1970-01-01 of a date, and back.
pub fn days(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    era * 146_097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719_468
}
pub fn date(days: i64) -> (i64, i64, i64) {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    (yoe + era * 400 + (m <= 2) as i64, m, doy - (153 * mp + 2) / 5 + 1)
}
/// 0 is Sunday, as `getUTCDay()`.
pub fn weekday(days: i64) -> i64 {
    (days + 4).rem_euclid(7)
}
/// "2026-12-24" to days since 1970, None when it is not a date.
pub fn parse_day(s: &str) -> Option<i64> {
    let mut p = s.splitn(3, '-').map(|x| x.parse::<i64>().ok());
    let (y, m, d) = (p.next()??, p.next()??, p.next()??);
    ((1..=12).contains(&m) && (1..=31).contains(&d)).then(|| days(y, m, d))
}
pub fn show_day(n: i64) -> String {
    let (y, m, d) = date(n);
    format!("{y:04}-{m:02}-{d:02}")
}
/// How far Bratislava is ahead of UTC at a moment, in milliseconds: an hour, two from the last Sunday of March to the
/// last Sunday of October (both at 01:00 UTC).
pub fn offset_ms(ms: i64) -> i64 {
    let (y, _, _) = date(ms.div_euclid(86_400_000));
    let turn = |m| {
        let last = days(y, m, 31);
        (last - weekday(last)) * 86_400_000 + 3_600_000
    };
    if ms >= turn(3) && ms < turn(10) { 7_200_000 } else { 3_600_000 }
}
/// "2026-12-24 10:05:00" in Bratislava, `new Date(ms).toLocaleString('sv-SE', { timeZone: 'Europe/Bratislava' })`
pub fn local(ms: i64) -> String {
    let t = ms + offset_ms(ms);
    let s = t.rem_euclid(86_400_000) / 1000;
    format!("{} {:02}:{:02}:{:02}", show_day(t.div_euclid(86_400_000)), s / 3600, s / 60 % 60, s % 60)
}

// ---- regular expressions ----

/// A regular expression with JavaScript's syntax and meaning. Use `re!(r"...", "gi")`: it is built once a thread.
pub struct Re(regress::Regex);
/// One match: `m.at(0)` is all of it, `m.at(1)` the first group, None when the group took no part.
pub struct Found<'a> {
    text: &'a str,
    m: regress::Match,
}
impl<'a> Found<'a> {
    pub fn at(&self, i: usize) -> Option<&'a str> {
        self.m.group(i).map(|r| &self.text[r])
    }
    /// The group, "" when it took no part.
    pub fn get(&self, i: usize) -> &'a str {
        self.at(i).unwrap_or("")
    }
    /// In bytes, not UTF-16.
    pub fn start(&self) -> usize {
        self.m.start()
    }
    pub fn end(&self) -> usize {
        self.m.end()
    }
}
impl Re {
    /// Flags i, m, s, u, v; g means nothing here (`find` is the first match, `all` every one).
    pub fn new(pattern: &str, flags: &str) -> Re {
        Re(regress::Regex::with_flags(pattern, flags.replace('g', "").as_str()).unwrap_or_else(|e| panic!("regex {pattern}: {e}")))
    }
    pub fn test(&self, s: &str) -> bool {
        self.0.find(s).is_some()
    }
    /// `s.match(re)` without g, `re.exec(s)`
    pub fn find<'a>(&self, s: &'a str) -> Option<Found<'a>> {
        self.0.find(s).map(|m| Found { text: s, m })
    }
    /// The first match that starts at this byte or after it (what came before still counts for `^`, `\b`, lookbehind).
    pub fn find_from<'a>(&self, s: &'a str, at: usize) -> Option<Found<'a>> {
        self.0.find_from(s, at).next().map(|m| Found { text: s, m })
    }
    /// `s.matchAll(re)`
    pub fn all<'a>(&'a self, s: &'a str) -> impl Iterator<Item = Found<'a>> + 'a {
        self.0.find_iter(s).map(move |m| Found { text: s, m })
    }
    /// `s.replace(re, …)` with g: every match. `with` gets the match and returns what stands there instead.
    pub fn replace_all(&self, s: &str, mut with: impl FnMut(&Found) -> String) -> String {
        let mut out = String::with_capacity(s.len());
        let mut at = 0;
        for m in self.all(s) {
            out.push_str(&s[at..m.start()]);
            out.push_str(&with(&m));
            at = m.end();
        }
        out.push_str(&s[at..]);
        out
    }
    /// `s.replace(re, …)` without g: the first match.
    pub fn replace(&self, s: &str, with: impl FnOnce(&Found) -> String) -> String {
        match self.find(s) {
            Some(m) => format!("{}{}{}", &s[..m.start()], with(&m), &s[m.end()..]),
            None => s.to_string(),
        }
    }
    /// `s.replace(re, 'plain text')` with g; `$` means nothing in it.
    pub fn sub(&self, s: &str, with: &str) -> String {
        self.replace_all(s, |_| with.to_string())
    }
    /// `s.split(re)`; the groups stand between the parts, as in JavaScript.
    pub fn split<'a>(&'a self, s: &'a str) -> Vec<&'a str> {
        if s.is_empty() {
            return if self.test(s) { vec![] } else { vec![s] };
        }
        let (mut out, mut at) = (vec![], 0);
        for m in self.all(s) {
            // an empty match at an edge splits nothing
            if m.end() == m.start() && (m.start() == at || m.start() == s.len()) || m.start() == s.len() {
                continue;
            }
            out.push(&s[at..m.start()]);
            for g in 1..=m.m.captures.len() {
                out.push(m.get(g));
            }
            at = m.end();
        }
        out.push(&s[at..]);
        out
    }
}
/// `re!(r"^\d+$")`, `re!(r"k:(.*)", "i")`: a `&'static Re`, built at its first use.
#[macro_export]
macro_rules! re {
    ($p:expr) => {
        re!($p, "")
    };
    ($p:expr, $f:expr) => {{
        thread_local!(static RE: &'static $crate::js::Re = Box::leak(Box::new($crate::js::Re::new($p, $f))));
        RE.with(|r| *r)
    }};
}

/// Random bytes, `crypto.randomBytes(n)`.
pub fn random<const N: usize>() -> [u8; N] {
    let mut b = [0; N];
    getrandom::fill(&mut b).expect("random");
    b
}
/// `Math.random()`
pub fn chance() -> f64 {
    (u64::from_le_bytes(random::<8>()) >> 11) as f64 / (1u64 << 53) as f64
}

/// What `JSON.parse` says about a text that is not JSON: exactly for an empty or cut one and for one that begins as no
/// JSON does (a web page), near enough for a mistake further in.
pub fn json_error(text: &str) -> String {
    let e = serde_json::from_str::<serde::de::IgnoredAny>(text).err();
    if e.as_ref().is_none_or(|e| e.is_eof()) {
        return "Unexpected end of JSON input".into();
    }
    let units: Vec<u16> = text.encode_utf16().collect();
    let space = units.iter().take_while(|u| matches!(**u, 9 | 10 | 13 | 32)).count();
    let begins = matches!(units[space], 0x22 | 0x2d | 0x30..=0x39 | 0x5b | 0x66 | 0x6e | 0x74 | 0x7b);
    let at = match e {
        Some(e) if begins => {
            let line: usize = text.split('\n').take(e.line().saturating_sub(1)).map(|l| l.len() + 1).sum();
            let byte = (line + e.column().saturating_sub(1)).min(text.len());
            (text.as_bytes()[..byte].iter().filter(|b| **b & 0xc0 != 0x80).count()).min(units.len() - 1)
        }
        _ => space,
    };
    let show = |r: std::ops::Range<usize>| String::from_utf16_lossy(&units[r]);
    let near = if units.len() <= 40 {
        format!("\"{text}\"")
    } else {
        let (from, to) = (at.saturating_sub(10), (at + 10).min(units.len()));
        format!("{}\"{}\"{}", if from > 0 { "..." } else { "" }, show(from..to), if to < units.len() { "..." } else { "" })
    };
    format!("Unexpected token '{}', {near} is not valid JSON", show(at..at + 1))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strings_count_as_javascript_does() {
        assert_eq!(len16("a😀b"), 4);
        assert_eq!(slice16("čas😀x", 1, 3), "as");
        assert_eq!(slice16("čas😀x", 0, 4), "čas");
        assert_eq!(slice16("abc", 1, 99), "bc");
        assert_eq!(slice16("č", 1, 5), "");
        assert_eq!(trim("\u{feff} a\u{a0}"), "a");
        assert_eq!(fold("Ďábel Ľ"), "dabel l");
    }

    #[test]
    fn numbers_read_as_javascript_does() {
        assert_eq!(number(" 12 "), 12.0);
        assert_eq!(number(""), 0.0);
        assert!(number("12a").is_nan() && number("inf").is_nan() && number("nan").is_nan());
        assert_eq!(integer("1e3"), Some(1000));
        assert_eq!(integer("1.5"), None);
    }

    #[test]
    fn keys_go_in_javascript_order() {
        assert_eq!(stringify(&parse(r#"{"b":1.0,"10":2,"9":[],"01":{}}"#).unwrap()), r#"{"9":[],"10":2,"b":1,"01":{}}"#);
    }

    #[test]
    fn json_is_taken_as_javascript_takes_it() {
        assert_eq!(parse(r#"["\ud83d","\ud83d\ude00","\\ud83d","\ude00x",1e999,-1E+999,1e3,"1e999"]"#).map(|v| stringify(&v)).as_deref(), Some("[\"\u{fffd}\",\"😀\",\"\\\\ud83d\",\"\u{fffd}x\",null,null,1000,\"1e999\"]"));
        assert_eq!(parse_bytes(b"\xef\xbb\xbf{\"a\":\"\xff\"}").map(|v| stringify(&v)).as_deref(), Some("{\"a\":\"\u{fffd}\"}"));
        assert!(parse("{").is_none() && parse(r#"["\ud8"]"#).is_none() && parse("[1.2.3]").is_none());
    }

    #[test]
    fn time_in_bratislava() {
        assert_eq!(local(1_798_110_520_204), "2026-12-24 12:08:40");
        // the hour changes on 29 March 2026 at 01:00 UTC
        assert_eq!(local(1_774_745_999_000), "2026-03-29 01:59:59");
        assert_eq!(local(1_774_746_000_000), "2026-03-29 03:00:00");
        assert_eq!(show_day(parse_day("2024-02-29").unwrap() + 1), "2024-03-01");
        assert_eq!(weekday(parse_day("2026-12-24").unwrap()), 4);
    }

    #[test]
    fn regular_expressions_and_split() {
        assert_eq!(re!(r"(\s+)").split("a b  c"), ["a", " ", "b", "  ", "c"]);
        assert_eq!(re!(r"[\s,]+").split(" a,b"), ["", "a", "b"]);
        assert_eq!(re!(r"(?<!x)a", "g").sub("xa a", "-"), "xa -");
        assert_eq!(re!(r"b(c)?").find("ab").unwrap().at(1), None);
    }

    #[test]
    fn slovak_order() {
        let mut l = ["Ď", "Ch", "I", "H", "Cz", "Č", "D"];
        l.sort_by(|a, b| compare(a, b));
        assert_eq!(l, ["Cz", "Č", "D", "Ď", "H", "Ch", "I"]);
        assert_eq!(compare_base("mária", "Maria"), Ordering::Equal);
        assert_eq!(compare_numeric("Sála 10", "Sála 9"), Ordering::Greater);
    }
}

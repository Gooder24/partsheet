//! What the import takes from HTML, as node-html-parser 9 (`parse(html, { comment: false })`) reads it: the tree with
//! its rules for tags nobody closed, the text and inner HTML of an element, attributes, and the CSS selectors the
//! sources use. Every step goes without recursion: a page nested a million deep must not end the server.
use std::cell::OnceCell;
use std::sync::LazyLock;

use base64::Engine;

use crate::{js, re};

pub const ROOT: usize = 0;
const FRAME: &str = "documentfragmentcontainer";
const VOID: [&str; 14] = ["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"];

/// A tag's name is known to the parser in small or in capital letters, not mixed: the small one, None for a mixed one.
fn plain(tag: &str) -> Option<String> {
    let small = tag.to_lowercase();
    (small == tag || tag.to_uppercase() == tag).then_some(small)
}
fn is_void(tag: &str) -> bool {
    plain(tag).is_some_and(|t| VOID.contains(&&*t))
}
/// what stands in them is one text, not tags
fn is_block_text(tag: &str) -> bool {
    matches!(&*tag.to_ascii_lowercase(), "script" | "noscript" | "style" | "pre")
}
/// kElementsClosedByOpening: an open `open` ends where `tag` begins.
fn closed_by_opening(open: &str, tag: &str) -> bool {
    let (Some(open), Some(tag)) = (plain(open), plain(tag)) else { return false };
    match &*open {
        "li" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "optgroup" => tag == open,
        "p" => matches!(&*tag, "p" | "div"),
        "b" => tag == "div",
        "td" | "th" => matches!(&*tag, "td" | "th" | "tr" | "tbody" | "tfoot"),
        "tr" => matches!(&*tag, "tr" | "tbody" | "tfoot"),
        "thead" | "tbody" => matches!(&*tag, "tbody" | "tfoot"),
        "dt" | "dd" => matches!(&*tag, "dt" | "dd"),
        "option" => matches!(&*tag, "option" | "optgroup"),
        _ => false,
    }
}
/// kElementsClosedByClosing: an open `open` ends where `tag` ends.
fn closed_by_closing(open: &str, tag: &str) -> bool {
    let Some(tag) = plain(tag) else { return false };
    match &*open.to_uppercase() {
        "LI" => matches!(&*tag, "ul" | "ol"),
        "A" | "B" | "I" | "P" => tag == "div",
        "TD" | "TH" => matches!(&*tag, "tr" | "table" | "thead" | "tbody" | "tfoot"),
        "TR" => matches!(&*tag, "table" | "thead" | "tbody" | "tfoot"),
        "TBODY" | "TFOOT" => tag == "table",
        "DT" | "DD" => matches!(&*tag, "dl" | "body" | "html"),
        "OPTION" => matches!(&*tag, "select" | "optgroup" | "datalist"),
        "OPTGROUP" => tag == "select",
        _ => false,
    }
}

enum Kind {
    Root,
    Text(String),
    Tag(Tag),
}
struct Tag {
    name: String,
    /// the space between the name and the attributes
    space: char,
    /// the attributes as they are written
    raw: String,
    /// decoded, names in small letters
    attrs: OnceCell<Vec<(String, String)>>,
}
struct Node {
    kind: Kind,
    parent: Option<usize>,
    kids: Vec<usize>,
}

/// name and value of each attribute as written, the value without its quotes
fn attributes(raw: &str) -> impl Iterator<Item = (&str, &str)> {
    re!(r#"([_a-zA-Z()[\]#@$.?:][a-zA-Z0-9-._:()[\]#]*)(?:\s*=\s*((?:'[^']*')|(?:"[^"]*")|\S+))?"#).all(raw).map(|m| {
        let v = m.get(2);
        // an opening quote takes the last character with it, whatever it is
        (m.get(1), v.strip_prefix(['\'', '"']).map_or(v, |v| v.char_indices().next_back().map_or("", |(i, _)| &v[..i])))
    })
}
impl Tag {
    fn attr(&self, name: &str) -> Option<&str> {
        let all = self.attrs.get_or_init(|| {
            let mut out: Vec<(&str, &str)> = vec![];
            for (k, v) in attributes(&self.raw).filter(|a| a.0 != "__proto__") {
                match out.iter_mut().find(|a| a.0 == k) {
                    Some(old) if old.1.is_empty() => old.1 = v,
                    Some(_) => {}
                    None => out.push((k, v)),
                }
            }
            out.into_iter().map(|(k, v)| (k.to_lowercase(), decode_html(v, true))).collect()
        });
        all.iter().rev().find(|a| a.0 == name).map(|a| &*a.1)
    }
}

/// A parsed page. Its elements are numbers; ROOT is the whole of it.
pub struct Html(Vec<Node>);

impl Html {
    fn add(&mut self, parent: usize, kind: Kind) -> usize {
        self.0.push(Node { kind, parent: Some(parent), kids: vec![] });
        let id = self.0.len() - 1;
        self.0[parent].kids.push(id);
        id
    }
    fn tag(&self, id: usize) -> Option<&Tag> {
        if let Kind::Tag(t) = &self.0[id].kind { Some(t) } else { None }
    }
    fn name(&self, id: usize) -> &str {
        self.tag(id).map_or("", |t| &t.name)
    }

    pub fn parse(html: &str) -> Html {
        let mut doc = Html(vec![Node { kind: Kind::Root, parent: None, kids: vec![] }]);
        let data = format!("<{FRAME}>{html}</{FRAME}>");
        let data_end = data.len() - FRAME.len() - 3;
        let markup = if html.contains("<![CDATA[") {
            re!(r#"<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<(/?)([a-zA-Z][-.:0-9_a-zA-Z@\xB7\xC0-\xD6\xD8-\xF6\u00F8-\u03A1\u03A3-\u03D9\u03DB-\u03EF\u03F7-\u03FF\u0400-\u04FF\u0500-\u052F\u1D00-\u1D2B\u1D6B-\u1D77\u1D79-\u1D9A\u1E00-\u1E9B\u1F00-\u1F15\u1F18-\u1F1D\u1F20-\u1F45\u1F48-\u1F4D\u1F50-\u1F57\u1F59\u1F5B\u1F5D\u1F5F-\u1F7D\u1F80-\u1FB4\u1FB6-\u1FBC\u1FBE\u1FC2-\u1FC4\u1FC6-\u1FCC\u1FD0-\u1FD3\u1FD6-\u1FDB\u1FE0-\u1FEC\u1FF2-\u1FF4\u1FF6-\u1FFC\u2126\u212A-\u212B\u2132\u214E\u2160-\u2188\u2C60-\u2C7F\uA722-\uA787\uA78B-\uA78E\uA790-\uA7AD\uA7B0-\uA7B7\uA7F7-\uA7FF\uAB30-\uAB5A\uAB5C-\uAB5F\uAB64-\uAB65\uFB00-\uFB06\uFB13-\uFB17\uFF21-\uFF3A\uFF41-\uFF5A\x37F-\u1FFF\u200C-\u200D\u203F-\u2040\u2070-\u218F\u2C00-\u2FEF\u3001-\uD7FF\uF900-\uFDCF\uFDF0-\uFFFD]*)((?:\s+[^>]*?(?:(?:'[^']*')|(?:"[^"]*"))?)*)\s*(/?)>"#, "u")
        } else {
            re!(r#"<!--[\s\S]*?-->|<(/?)([a-zA-Z][-.:0-9_a-zA-Z@\xB7\xC0-\xD6\xD8-\xF6\u00F8-\u03A1\u03A3-\u03D9\u03DB-\u03EF\u03F7-\u03FF\u0400-\u04FF\u0500-\u052F\u1D00-\u1D2B\u1D6B-\u1D77\u1D79-\u1D9A\u1E00-\u1E9B\u1F00-\u1F15\u1F18-\u1F1D\u1F20-\u1F45\u1F48-\u1F4D\u1F50-\u1F57\u1F59\u1F5B\u1F5D\u1F5F-\u1F7D\u1F80-\u1FB4\u1FB6-\u1FBC\u1FBE\u1FC2-\u1FC4\u1FC6-\u1FCC\u1FD0-\u1FD3\u1FD6-\u1FDB\u1FE0-\u1FEC\u1FF2-\u1FF4\u1FF6-\u1FFC\u2126\u212A-\u212B\u2132\u214E\u2160-\u2188\u2C60-\u2C7F\uA722-\uA787\uA78B-\uA78E\uA790-\uA7AD\uA7B0-\uA7B7\uA7F7-\uA7FF\uAB30-\uAB5A\uAB5C-\uAB5F\uAB64-\uAB65\uFB00-\uFB06\uFB13-\uFB17\uFF21-\uFF3A\uFF41-\uFF5A\x37F-\u1FFF\u200C-\u200D\u203F-\u2040\u2070-\u218F\u2C00-\u2FEF\u3001-\uD7FF\uF900-\uFDCF\uFDF0-\uFFFD]*)((?:\s+[^>]*?(?:(?:'[^']*')|(?:"[^"]*"))?)*)\s*(/?)>"#, "u")
        };
        let mut stack = vec![ROOT];
        let mut text_from = None;
        let mut at = 0;
        while let Some(m) = markup.find_from(&data, at) {
            let (start, end) = (m.start(), m.end());
            let (mut closes, name, mut attrs, mut closed) = (!m.get(1).is_empty(), m.get(2), m.get(3).to_string(), !m.get(4).is_empty());
            // <a href=/x/>: the slash belongs to the address
            if closed && !closes && re!(r#"(?:^|\s)[^\s"'<>=/]+\s*=\s*[^\s"'<>`]+$"#).test(&attrs) && !is_void(name) {
                attrs.push('/');
                closed = false;
            }
            let mut open = *stack.last().unwrap();
            if let Some(from) = text_from.filter(|f| *f < start) {
                doc.add(open, Kind::Text(data[from..start].into()));
            }
            at = end;
            text_from = Some(end);
            if m.get(0).starts_with("<![CDATA[") {
                doc.add(open, Kind::Text(m.get(0).into()));
                continue;
            }
            if name == FRAME || m.get(0).starts_with("<!") {
                continue;
            }
            if !closes {
                while !closed && closed_by_opening(doc.name(open), name) {
                    stack.pop();
                    open = *stack.last().unwrap();
                }
                let mut rest = attrs.chars();
                let space = rest.next().unwrap_or(' ');
                let el = doc.add(open, Kind::Tag(Tag { name: name.into(), space, raw: rest.as_str().into(), attrs: OnceCell::new() }));
                stack.push(el);
                if is_block_text(name) {
                    let close = format!("</{name}>");
                    let close_at = data[end..].find(&close).map(|i| i + end);
                    let text_end = close_at.unwrap_or(data_end);
                    let text = &data[end.min(text_end)..end.max(text_end)];
                    if !js::trim(text).is_empty() {
                        doc.add(el, Kind::Text(text.into()));
                    }
                    match close_at {
                        Some(i) => {
                            at = i + close.len();
                            text_from = Some(at);
                            closes = true;
                        }
                        // the rest of the page is this text
                        None => at = data.len(),
                    }
                }
            }
            while closes || closed || is_void(name) {
                let open = *stack.last().unwrap();
                if doc.name(open) == name {
                    stack.pop();
                    break;
                }
                let around = stack.len().checked_sub(2).map_or("", |i| doc.name(stack[i]));
                let ends_p = || {
                    let name = name.to_lowercase();
                    doc.name(open).eq_ignore_ascii_case("p") && around.to_lowercase() == name && !matches!(&*name, "a" | "audio" | "del" | "ins" | "map" | "noscript" | "video")
                };
                if !closed_by_closing(doc.name(open), name) && !ends_p() {
                    break;
                }
                stack.pop();
            }
        }
        // the tags nobody closed go away and leave what is in them
        while stack.len() > 1 {
            let last = stack.pop().unwrap();
            let before = *stack.last().unwrap();
            let parent = doc.0[last].parent.unwrap();
            let Some(grand) = doc.0[parent].parent else { continue };
            let twice = parent == before && doc.name(last).to_uppercase() == doc.name(before).to_uppercase();
            if twice {
                stack.pop();
            }
            let to = if twice { grand } else { before };
            doc.0[before].kids.retain(|k| *k != last);
            let kids = std::mem::take(&mut doc.0[last].kids);
            for k in &kids {
                doc.0[*k].parent = Some(to);
            }
            doc.0[to].kids.extend(kids);
        }
        doc
    }

    /// Every element under `scope` that fits the selector, in the order of the page: `h1 span`, `div.a, #b`,
    /// `[href*="x"]`, `[href^="x"]`.
    pub fn select(&self, scope: usize, selector: &str) -> Vec<usize> {
        let any: Vec<Vec<Vec<Test>>> = selector.split(',').map(|s| s.split_whitespace().map(tests).collect()).collect();
        let mut out = vec![];
        let mut stack: Vec<usize> = self.0[scope].kids.iter().rev().copied().collect();
        while let Some(id) = stack.pop() {
            if any.iter().any(|path| self.fits(scope, id, path)) {
                out.push(id);
            }
            stack.extend(self.0[id].kids.iter().rev());
        }
        out
    }
    pub fn first(&self, scope: usize, selector: &str) -> Option<usize> {
        self.select(scope, selector).first().copied()
    }
    fn fits(&self, scope: usize, id: usize, path: &[Vec<Test>]) -> bool {
        let (last, above) = path.split_last().expect("selector");
        if !self.passes(id, last) {
            return false;
        }
        let mut at = id;
        above.iter().rev().all(|want| {
            while let Some(up) = self.0[at].parent.filter(|p| *p != scope) {
                at = up;
                if self.passes(up, want) {
                    return true;
                }
            }
            false
        })
    }
    fn passes(&self, id: usize, tests: &[Test]) -> bool {
        self.tag(id).is_some_and(|tag| tests.iter().all(|t| match t {
            Test::Name(n) => tag.name.to_lowercase() == *n,
            Test::Id(v) => tag.attr("id") == Some(v),
            Test::Class(v) => tag.attr("class").is_some_and(|c| c.split(js::is_space).any(|x| x == v)),
            Test::Has(n, v) => tag.attr(n).is_some_and(|a| a.contains(v)),
            Test::Starts(n, v) => tag.attr(n).is_some_and(|a| a.starts_with(v)),
        }))
    }

    /// `el.getAttribute(name)`
    pub fn attr(&self, id: usize, name: &str) -> Option<&str> {
        self.tag(id)?.attr(name)
    }
    /// `el.classList.contains(cls)`: the parser fills classList from the first class attribute, not the last one
    pub fn has_class(&self, id: usize, cls: &str) -> bool {
        self.tag(id).is_some_and(|t| {
            re!(r"(?:^|\s)(?:id|class)\s*=", "i").test(&t.raw)
                && attributes(&t.raw).find(|a| a.0.eq_ignore_ascii_case("class")).is_some_and(|a| decode_html(a.1, true).split(js::is_space).any(|x| x == cls))
        })
    }
    pub fn remove(&mut self, id: usize) {
        if let Some(p) = self.0[id].parent.take() {
            self.0[p].kids.retain(|k| *k != id);
        }
    }

    /// `el.textContent`
    pub fn text(&self, id: usize) -> String {
        let (mut out, mut raw) = (String::new(), String::new());
        let mut stack = vec![Some(id)];
        while let Some(at) = stack.pop() {
            // None is the end of an element; an entity does not go over its edge
            let Some(at) = at else {
                out += &decode_html(&std::mem::take(&mut raw), false);
                continue;
            };
            match &self.0[at].kind {
                Kind::Text(t) => raw += t,
                kind => {
                    out += &decode_html(&std::mem::take(&mut raw), false);
                    let name = if let Kind::Tag(t) = kind { t.name.to_ascii_lowercase() } else { String::new() };
                    match &*name {
                        "br" => out.push('\n'),
                        "script" | "style" => out.extend(self.0[at].kids.iter().map(|k| if let Kind::Text(t) = &self.0[*k].kind { &**t } else { "" })),
                        _ => {
                            stack.push(None);
                            stack.extend(self.0[at].kids.iter().rev().map(|k| Some(*k)));
                        }
                    }
                }
            }
        }
        out
    }
    /// The text with every run of space as one space, trimmed; "" without an element.
    pub fn node_text(&self, id: Option<usize>) -> String {
        id.map_or(String::new(), |id| js::one_line(&self.text(id)))
    }
    /// `el.innerHTML`, as written
    pub fn inner(&self, id: usize) -> String {
        let mut out = String::new();
        // an element and whether it only waits for its end
        let mut stack: Vec<(usize, bool)> = self.0[id].kids.iter().rev().map(|k| (*k, false)).collect();
        while let Some((at, end)) = stack.pop() {
            match &self.0[at].kind {
                Kind::Text(t) => out += t,
                Kind::Tag(t) if end => out += &format!("</{}>", t.name),
                Kind::Tag(t) => {
                    out.push('<');
                    out += &t.name;
                    if !t.raw.is_empty() {
                        out.push(t.space);
                        out += &t.raw;
                    }
                    out.push('>');
                    if !VOID.contains(&&*t.name.to_lowercase()) {
                        stack.push((at, true));
                        stack.extend(self.0[at].kids.iter().rev().map(|k| (*k, false)));
                    }
                }
                Kind::Root => {}
            }
        }
        out
    }
}

enum Test {
    Name(String),
    Id(String),
    Class(String),
    Has(String, String),
    Starts(String, String),
}
fn tests(part: &str) -> Vec<Test> {
    re!(r#"([.#]?)([\w-]+)|\[(\w+)([*^])="([^"]*)"\]"#).all(part).map(|m| match (m.get(1), m.get(4)) {
        (".", _) => Test::Class(m.get(2).into()),
        ("#", _) => Test::Id(m.get(2).into()),
        (_, "*") => Test::Has(m.get(3).into(), m.get(5).into()),
        (_, "^") => Test::Starts(m.get(3).into(), m.get(5).into()),
        _ => Test::Name(m.get(2).into()),
    }).collect()
}

// ---- entities ----

/// The list of HTML's names as the entities library packs it (its decode tree, base64 of 16-bit words).
static TREE: LazyLock<Vec<u16>> = LazyLock::new(|| {
    let bytes = base64::engine::general_purpose::STANDARD.decode(include_str!("entities.b64")).expect("entities.b64");
    bytes.chunks_exact(2).map(|b| u16::from_le_bytes([b[0], b[1]])).collect()
});
/// what &#128; to &#159; mean: the characters of windows-1252
const C1: [u16; 32] = [
    0x20ac, 0x81, 0x201a, 0x192, 0x201e, 0x2026, 0x2020, 0x2021, 0x2c6, 0x2030, 0x160, 0x2039, 0x152, 0x8d, 0x17d, 0x8f, 0x90, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x2dc, 0x2122, 0x161, 0x203a, 0x153, 0x9d,
    0x17e, 0x178,
];

/// decodeHTML, or decodeHTMLAttribute: there a name without its semicolon counts only when no letter, digit or = follows.
fn decode_html(s: &str, attribute: bool) -> String {
    let mut out = String::with_capacity(s.len());
    let mut rest = s;
    while let Some(at) = rest.find('&') {
        out += &rest[..at];
        rest = &rest[at..];
        match if rest[1..].starts_with('#') { number(rest) } else { named(&rest.as_bytes()[1..], attribute) } {
            Some((c, len)) => {
                out += &c;
                rest = &rest[len..];
            }
            None => {
                out.push('&');
                rest = &rest[1..];
            }
        }
    }
    out + rest
}
/// The character of the &#…; that `s` begins with, and its length.
fn number(s: &str) -> Option<(String, usize)> {
    let (from, radix) = if s[2..].starts_with(['x', 'X']) { (3, 16) } else { (2, 10) };
    let digits = s[from..].chars().take_while(|c| c.is_digit(radix));
    let (mut n, mut end) = (0u32, from);
    for d in digits {
        n = n.saturating_mul(radix).saturating_add(d.to_digit(radix).unwrap());
        end += 1;
    }
    if end == from {
        return None;
    }
    let c = match n {
        0 => None,
        0x80..=0x9f => char::from_u32(C1[n as usize - 0x80] as u32),
        _ => char::from_u32(n),
    };
    Some((c.unwrap_or('\u{fffd}').into(), end + s[end..].starts_with(';') as usize))
}
/// The characters of the name after a & and how long it is with the &: the walk of EntityDecoder.stateNamedEntity.
fn named(input: &[u8], attribute: bool) -> Option<(String, usize)> {
    let tree = &*TREE;
    let length = |node: usize| (tree[node] >> 14) as usize;
    let flag = |node: usize| tree[node] & 0x2000 != 0;
    let value = |node: usize, len: usize| {
        let units = match length(node) {
            1 => vec![tree[node] & 0x1fff],
            2 => vec![tree[node + 1]],
            _ => tree[node + 1..node + 3].to_vec(),
        };
        (String::from_utf16_lossy(&units), len)
    };
    let (mut node, mut at) = (0, 0);
    // the last name that needs no semicolon, and its length with the &
    let mut found: Option<(usize, usize)> = None;
    let loose = |found: Option<(usize, usize)>| found.map(|(n, len)| value(n, len));
    while at < input.len() {
        if length(node) == 0 && flag(node) {
            // a run of letters with no branches, two packed in a word
            let run = (tree[node] >> 7 & 0x3f) as usize;
            for i in 0..run {
                let want = if i == 0 { tree[node] & 0x7f } else { tree[node + 1 + (i - 1) / 2] >> ((i - 1) % 2 * 8) & 0xff };
                match input.get(at) {
                    None => return if attribute { None } else { loose(found) },
                    Some(c) if *c as u16 == want => at += 1,
                    _ => return loose(found),
                }
            }
            node += 1 + run / 2;
        }
        let Some(&c) = input.get(at) else { break };
        if c == b';' && length(node) != 0 && flag(node) {
            return Some(value(node, at + 2));
        }
        let Some(next) = branch(tree, tree[node], node + length(node).max(1), c as u16) else {
            return if attribute && (length(node) == 0 || c == b'=' || c.is_ascii_alphanumeric()) { None } else { loose(found) };
        };
        node = next;
        if length(node) != 0 {
            if c == b';' {
                return Some(value(node, at + 2));
            }
            if !flag(node) {
                found = Some((node, at + 2));
            }
        }
        at += 1;
    }
    loose(found.filter(|f| !attribute || f.0 == node))
}
fn branch(tree: &[u16], current: u16, node: usize, c: u16) -> Option<usize> {
    let (count, jump) = ((current >> 7 & 0x3f) as usize, current & 0x7f);
    if count == 0 {
        return (jump != 0 && c == jump).then_some(node);
    }
    if jump != 0 {
        let i = c.checked_sub(jump)? as usize;
        return if i < count { (tree[node + i] as usize).checked_sub(1) } else { None };
    }
    let i = (0..count).find(|i| tree[node + i / 2] >> (i % 2 * 8) & 0xff == c)?;
    Some(tree[node + count.div_ceil(2) + i] as usize)
}

const NAMED: [(&str, char); 28] = [
    ("amp", '&'), ("lt", '<'), ("gt", '>'), ("quot", '"'), ("apos", '\''), ("nbsp", '\u{a0}'), ("shy", '\u{ad}'), ("szlig", 'ß'), ("ndash", '–'), ("mdash", '—'),
    ("hellip", '…'), ("bdquo", '„'), ("ldquo", '“'), ("rdquo", '”'), ("lsquo", '‘'), ("rsquo", '’'), ("sbquo", '‚'), ("laquo", '«'), ("raquo", '»'),
    ("copy", '©'), ("reg", '®'), ("euro", '€'), ("bull", '•'), ("middot", '·'), ("times", '×'), ("deg", '°'), ("sharp", '♯'), ("flat", '♭'),
];
const MARKS: [(&str, char); 8] =
    [("acute", '\u{301}'), ("grave", '\u{300}'), ("circ", '\u{302}'), ("uml", '\u{308}'), ("tilde", '\u{303}'), ("ring", '\u{30a}'), ("cedil", '\u{327}'), ("caron", '\u{30c}')];

/// HTML entities in text → characters: numeric ones, the common named ones and letters with a mark (&scaron;).
pub fn decode_entities(s: &str) -> String {
    // in UTF-16: a page may write an emoji as the two halves of its pair
    let mut out: Vec<u16> = Vec::with_capacity(s.len());
    let mut at = 0;
    for m in re!(r"&(#x[0-9a-f]+|#\d+|[a-z]+);", "i").all(s) {
        out.extend(s[at..m.start()].encode_utf16());
        at = m.end();
        let e = m.get(1);
        if let Some(n) = e.strip_prefix('#') {
            let code = n.strip_prefix(['x', 'X']).map_or_else(|| n.parse(), |h| u32::from_str_radix(h, 16));
            match code {
                Ok(half @ 0xd800..=0xdfff) => out.push(half as u16),
                Ok(1..) if code.clone().is_ok_and(|c| c <= 0x10ffff) => out.extend(char::from_u32(code.unwrap()).unwrap().encode_utf16(&mut [0; 2]).iter()),
                _ => out.extend(m.get(0).encode_utf16()),
            }
        } else if let Some((_, c)) = NAMED.iter().find(|n| n.0 == e) {
            out.push(*c as u16);
        } else if let Some(mark) = re!("^([a-z])(acute|grave|circ|uml|tilde|ring|cedil|caron)$", "i").find(e) {
            // &ACIRC; has no mark in the list, and JavaScript writes that
            let mark_of = MARKS.iter().find(|x| x.0 == mark.get(2)).map_or("undefined".into(), |x| x.1.to_string());
            out.extend(js::nfc(&format!("{}{mark_of}", mark.get(1))).encode_utf16());
        } else {
            out.extend(m.get(0).encode_utf16());
        }
    }
    out.extend(s[at..].encode_utf16());
    String::from_utf16_lossy(&out)
}

/// The page's <title>, entities decoded.
pub fn title_of(html: &str) -> String {
    re!(r"<title[^>]*>(.*?)</title>", "is").find(html).map_or(String::new(), |m| js::trim(&decode_entities(m.get(1))).to_string())
}

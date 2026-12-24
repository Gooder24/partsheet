//! Songs from a link: one reader per site, a fallback for any other page, and the search for a YouTube video.
//! supermusic.cz and pisnicky-akordy.cz show a song only to a browser that proves itself; the import does not get
//! around it and says to paste the song instead. A reader's Err is what JavaScript threw, told to the person.
use std::collections::HashSet;

use serde_json::Value;
use url::Url;

use crate::import::chords::{Ir, Segment, detect_language, normalize_chord, render_ir};
use crate::import::format::format_final;
use crate::import::html::{Html, ROOT, decode_entities, title_of};
use crate::import::net::{Page, fetch};
use crate::import::text::{marked_to_ir, plaintext_to_ir, split_title_artist, strip_song_meta, tokens};
use crate::{js, re};

#[derive(Default)]
struct Scrape {
    title: String,
    artist: String,
    ir: Vec<Ir>,
    confidence: f64,
    capo: i64,
    youtube: String,
    /// the reader already wrote B and H the Slovak way, whatever the song's language
    slovak: bool,
}
pub struct Song {
    pub title: String,
    pub artist: String,
    pub content: String,
    pub capo: i64,
    pub youtube: String,
}

const UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36";

async fn fetch_page(url: &str, ms: u64) -> Result<Page, String> {
    // tests only: PARTSHEET_SIET sends the same request to a stand-in server, ?url= holding the real address
    let siet = std::env::var("PARTSHEET_SIET").ok().filter(|s| !s.is_empty());
    let to = siet.as_ref().map_or(url.into(), |s| format!("{s}/?url={}", js::encode_uri_component(url)));
    let headers = vec![("user-agent", UA.into()), ("accept-language", "sk,cs;q=0.9,en;q=0.8".into())];
    let mut page = fetch(to, headers, None, ms).await?;
    if siet.is_some() {
        page.url = url.into();
    }
    Ok(page)
}

fn br_to_newline(s: &str) -> String {
    re!(r"<br\s*/?>", "i").sub(s, "\n")
}
fn strip_tags(s: &str) -> String {
    re!(r"<[^>]+>").sub(s, "")
}
fn segment(chord: &str, text: &str) -> Segment {
    Segment { chord: chord.into(), text: text.into() }
}

/// Names for the artist's field: each once, as many as fit (a longer list is taken for a broken title).
fn names(list: impl IntoIterator<Item = String>) -> String {
    let (mut out, mut seen) = (String::new(), HashSet::new());
    for n in list.into_iter().map(|x| js::one_line(&x)).filter(|x| !x.is_empty()) {
        if !seen.insert(n.clone()) {
            continue;
        }
        let more = if out.is_empty() { n } else { format!("{out}, {n}") };
        if !out.is_empty() && js::len16(&more) > 40 {
            break;
        }
        out = more;
    }
    out
}

fn watch(id: &str) -> String {
    format!("https://www.youtube.com/watch?v={id}")
}
/// The video a song's page shows or links, or "".
fn video_in(html: &str) -> String {
    let m = re!(r"youtube(?:-nocookie)?\.com/(?:embed/|watch\?v=)([\w-]{11})(?![\w-])").find(html).or_else(|| re!(r"youtu\.be/([\w-]{11})(?![\w-])").find(html));
    m.map_or(String::new(), |m| watch(m.get(1)))
}

fn scrape_supermusic(html: &str) -> Scrape {
    let page = Html::parse(html);
    let node = page.first(ROOT, "#chordText");
    let mut marked = false;
    let ir = node.map_or(vec![], |node| {
        let s = re!(r#"<a[^>]*\bdata-original="([^"]*)"[^>]*>.*?</a>"#, "is").replace_all(&br_to_newline(&page.inner(node)), |m| {
            marked = true;
            format!("\x01{}\x01", m.get(1))
        });
        marked_to_ir(&strip_tags(&s))
    });
    let (title, artist) = split_title_artist(&re!(r"\s*\|.*$", "su").sub(&title_of(html), ""), false);
    Scrape { title, artist, ir, confidence: if node.is_none() { 0.2 } else if marked { 0.9 } else { 0.35 }, ..Default::default() }
}

fn scrape_brnkni(html: &str) -> Scrape {
    let mut page = Html::parse(html);
    let node = page.first(ROOT, ".chordpad");
    let ir = node.map_or(vec![], |n| marked_to_ir(&strip_tags(&re!(r"<span[^>]*>([^<]*)</span>", "i").replace_all(&br_to_newline(&page.inner(n)), |m| format!("\x01{}\x01", m.get(1))))));
    // <h1>Song <span>Akordy</span></h1> <h2><a>Artist</a></h2>
    if let Some(extra) = page.first(ROOT, "h1 span") {
        page.remove(extra);
    }
    let artist = page.node_text(page.first(ROOT, "h2 a"));
    Scrape {
        title: page.node_text(page.first(ROOT, "h1")),
        artist: if artist == "Neznámý interpret" { String::new() } else { artist },
        ir,
        confidence: if node.is_some() { 0.85 } else { 0.2 },
        youtube: video_in(html),
        ..Default::default()
    }
}

fn scrape_mladeznicky(html: &str) -> Scrape {
    let page = Html::parse(html);
    let node = page.first(ROOT, ".accord");
    let ir = node.map_or(vec![], |node| {
        // <strong><span>[</span>f<sup>#</sup><span>]</span></strong> → \x01f#\x01: the sup holds the rest of the chord (#, 7, dim)
        // only <br> ends a line: the page's own newline after each <br /> would make every line a stanza
        let s = br_to_newline(&page.inner(node).replace('\n', ""));
        let s = re!(r"<strong>\s*<span>\[</span>([^<]*)<sup>(.*?)</sup>.*?</strong>", "is").replace_all(&s, |m| format!("\x01{}{}\x01", m.get(1), strip_tags(m.get(2))));
        marked_to_ir(&strip_tags(&s))
    });
    let mut title = page.node_text(page.first(ROOT, "h1#category"));
    if title.is_empty() {
        title = page.node_text(page.first(ROOT, "h1"));
    }
    let artist = page.select(ROOT, r#"[class*="post"]"#).into_iter().find_map(|p| {
        let text = page.text(p);
        let m = re!(r"Autor:\s*(.+)$", "u").find(&text)?;
        Some(js::trim(re!(r"\s+-\s+|\(", "u").split(js::trim(m.get(1))).first().unwrap_or(&"")).to_string())
    });
    Scrape { title, artist: artist.unwrap_or_default(), ir, confidence: if node.is_some() { 0.85 } else { 0.2 }, youtube: video_in(html), ..Default::default() }
}

/// "chorus: 2x" opens a part sung twice, "chorus 2x" without the colon only says to sing it again: the mark, whether
/// it opens and how many times.
fn mark_4334(comment: &str) -> Result<(String, bool, f64), String> {
    let m = re!(r"^(.*?)\s*(:?)\s*(?:(\d+)\s*x)?$", "iu").find(comment).ok_or("Cannot read properties of null (reading '1')")?;
    let word = js::trim(m.get(1));
    let mark = if re!(r"^\d+$").test(word) {
        format!("{word}.")
    } else if re!(r"^bridge(\s+\d+)?$", "i").test(word) {
        "B:".into()
    } else {
        format!("[{word}]")
    };
    Ok((mark, m.get(2) == ":", m.at(3).map_or(1.0, js::number)))
}

fn scrape_4334(html: &str) -> Result<Scrape, String> {
    let page = Html::parse(html);
    let cont = page.first(ROOT, ".chordwp-container");
    let mut ir: Vec<Ir> = vec![];
    if let Some(cont) = cont {
        // the lines of the part being read, which "2x" at its head wraps in /: :/
        let mut part: Vec<usize> = vec![];
        let mut times = 1.0;
        let close = |ir: &mut Vec<Ir>, part: &mut Vec<usize>, times: &mut f64| {
            if *times > 1.0 && !part.is_empty() {
                if let Ir::Lyric(first) = &mut ir[part[0]] {
                    first.insert(0, segment("", "/: "));
                }
                if let Ir::Lyric(last) = &mut ir[part[part.len() - 1]] {
                    last.push(segment("", &if *times > 2.0 { format!(" :/ {}x", js::show(*times)) } else { " :/".into() }));
                }
            }
            part.clear();
            *times = 1.0;
        };
        // a chord before the first word or after the last one stands in a side box next to the row, in the same wrapper
        for row in page.select(cont, "div.chwp-lyrics-row-wrapper, span.chwp-comment") {
            if page.has_class(row, "chwp-comment") {
                let text = page.text(row);
                let text = js::trim(&text);
                if text.is_empty() {
                    continue;
                }
                close(&mut ir, &mut part, &mut times);
                // "1 + 2": both stanzas again
                if re!(r"^\d+(\s*\+\s*\d+)+$").test(text) {
                    ir.extend(text.split('+').flat_map(|n| [Ir::Blank, Ir::Marker(format!("{}.", js::trim(n))), Ir::Blank]));
                    continue;
                }
                let (mark, opens, n) = mark_4334(text)?;
                ir.extend([Ir::Blank, Ir::Marker(mark)]);
                if opens { times = n } else { ir.push(Ir::Blank) }
                continue;
            }
            let mut segments: Vec<Segment> = vec![];
            let mut chords: Vec<String> = vec![];
            for wrap in page.select(row, "span.chwp-chord-lyrics-wrapper") {
                let parts: Vec<String> = page.select(wrap, "span.chwp-chord").into_iter().filter(|c| !page.has_class(*c, "chwp-empty-chord")).map(|c| page.text(c).replace(js::is_space, "")).filter(|c| !c.is_empty()).collect();
                let words: String = page.select(wrap, "span.chwp-words").into_iter().map(|w| page.text(w).replace('\u{a0}', " ")).collect();
                segments.push(segment(&parts.join(" "), &words));
                chords.extend(parts);
            }
            ir.push(if segments.iter().any(|s| !js::trim(&s.text).is_empty()) {
                part.push(ir.len());
                Ir::Lyric(segments)
            } else if chords.is_empty() {
                Ir::Blank
            } else {
                Ir::ChordOnly(chords)
            });
        }
        close(&mut ir, &mut part, &mut times);
    }
    let artist = names(page.select(ROOT, r#".entry-meta a[href*="/umelci/"]"#).into_iter().map(|a| page.node_text(Some(a))));
    Ok(Scrape { title: page.node_text(page.first(ROOT, "h1")), artist, ir, confidence: if cont.is_some() { 0.9 } else { 0.2 }, youtube: video_in(html), ..Default::default() })
}

fn scrape_proscholy(html: &str) -> Scrape {
    let page = Html::parse(html);
    let cont = page.first(ROOT, ".song-lyrics").or_else(|| page.first(ROOT, ".song-part").map(|_| ROOT));
    let mut ir: Vec<Ir> = vec![];
    for part in cont.map_or(vec![], |c| page.select(c, ".song-part")) {
        let lines = page.select(part, ".song-line");
        // a part of nothing but comments is the site's note about the notation, not words to sing
        if !lines.iter().any(|l| !page.has_class(*l, "song-line--comment") && !js::trim(&page.text(*l)).is_empty()) {
            continue;
        }
        let mut refrain = page.has_class(part, "song-part-refrain");
        for line in lines {
            let mut segments: Vec<Segment> = vec![];
            let tag = page.first(line, ".song-part-tag").map_or(String::new(), |t| page.text(t));
            if refrain {
                ir.push(Ir::Marker("®:".into()));
                refrain = false;
            } else if !js::trim(&tag).is_empty() {
                segments.push(segment("", &format!("{} ", js::trim(&tag))));
            }
            for ch in page.select(line, ".chord").into_iter().filter(|c| page.has_class(*c, "chord")) {
                let of = |cls: &str| page.first(ch, cls).map_or(String::new(), |e| page.text(e));
                let mut chord = js::trim(&(of(".chord-base") + &of(".chord-variant") + &of(".chord-extension"))).to_string();
                let bass = of(".chord-bass");
                if !js::trim(&bass).is_empty() {
                    chord += &format!("/{}", js::trim(&bass.replace('/', "")));
                }
                segments.push(segment(js::trim(&chord.replace('\u{200b}', "")), &of(".chord-text")));
            }
            ir.push(if segments.is_empty() { Ir::Blank } else { Ir::Lyric(segments) });
        }
        ir.push(Ir::Blank);
    }
    let mut title = js::trim(&re!(r"\s*[–-]\s*(ProScholy|Zpěvník).*$", "iu").sub(&title_of(html), "")).to_string();
    if title.is_empty() {
        title = page.node_text(page.first(ROOT, "h1"));
    }
    // the authors; those of a translation only (title="text") when the song names no other
    let authors = page.first(ROOT, ".author-label").map_or(vec![], |l| page.select(l, r#"a[href^="/autor/"]"#));
    let own: Vec<usize> = authors.iter().copied().filter(|a| page.attr(*a, "title").unwrap_or("").is_empty()).collect();
    let artist = names(if own.is_empty() { authors } else { own }.into_iter().map(|a| page.node_text(Some(a))));
    Scrape { title, artist, ir, confidence: if cont.is_some() { 0.9 } else { 0.2 }, capo: proscholy_capo(html).unwrap_or(0), youtube: video_in(html), ..Default::default() }
}
/// The page's data is one JSON list where "capo",157 means: the capo is the 157th item.
fn proscholy_capo(html: &str) -> Option<i64> {
    let data = re!(r#"<script[^>]*id="__NUXT_DATA__"[^>]*>(.*?)</script>"#, "s").find(html)?.get(1);
    let at: usize = re!(r#""capo",(\d+)"#).find(data)?.get(1).parse().ok()?;
    Some(js::number_of(js::parse(data)?.get(at)?) as i64)
}

fn scrape_pisnicky(html: &str) -> Scrape {
    let ir = re!(r"<pre[^>]*>(.*?)</pre>", "is").find(html).map_or(vec![], |pre| {
        let s = re!(r#"<span[^>]*class=["']?akord["']?[^>]*>(.*?)</span>"#, "is").replace_all(&br_to_newline(pre.get(1)), |m| m.get(1).into());
        plaintext_to_ir(&decode_entities(&strip_tags(&s)))
    });
    let (mut title, artist) = split_title_artist(&re!(r"\s*-\s*akordy a text.*$", "iu").sub(&title_of(html), ""), true);
    if title.is_empty() {
        let page = Html::parse(html);
        title = page.select(ROOT, "h1").into_iter().map(|h| page.node_text(Some(h))).find(|t| !t.is_empty() && !re!("akordy", "i").test(t)).unwrap_or_default();
    }
    let confidence = if ir.is_empty() { 0.2 } else { 0.9 };
    Scrape { title, artist, ir, confidence, ..Default::default() }
}

/// What songs.worshipleaderapp.com/api/get answers about a song: <verse>, <chorus>, <bridge>, <prechorus> and <repeat>
/// with <chord> inside the words. `virtual`: taken over from the song in another language.
fn read_worship(d: &Value) -> Result<Scrape, String> {
    let text = |v: &Value| if v.is_null() { String::new() } else { js::text_of(v) };
    let list = |v: &Value| v.as_array().cloned().unwrap_or_default();
    let xml = text(&d["songxml"]);
    let flat = |c: &str| decode_entities(c).replace('&', "b");
    let all = re!("<chord>(.*?)</chord>", "is").all(&xml).map(|m| flat(m.get(1))).collect::<Vec<_>>().join(" ");
    // H and B, B& and B, or only B: then the key says whether B is the flat one (F, C, D minor…) or the natural one
    let english = !all.contains('H') && (d["lang"] == "en" || all.contains("Bb") || !re!("^([BCF]|[ABDEG][b&]|[CDFG]m)$").test(&text(&d["songkey"])));
    // one <chord> may hold more of them ("D Em C", "DmG") or one in brackets
    let chords = |c: &str| {
        let bare = re!(r"[()\s]+").sub(&flat(&strip_tags(c)), " ");
        let bare = js::trim(&bare);
        let mut each: Vec<&str> = re!(r"[A-H][#b]?(?:maj|min|mi|m|dim|aug|sus|add|\+|\d)*(?:/[A-H][#b]?)?").all(bare).map(|m| m.get(0)).collect();
        if each.concat() != bare.replace(' ', "") {
            each = bare.split(' ').collect();
        }
        each.iter().map(|x| normalize_chord(x, english)).collect::<Vec<_>>().join(" ")
    };
    let s = br_to_newline(&re!(r"\r?\n").sub(&xml, ""));
    let s = re!(r"<(verse|chorus|bridge|prechorus)[^>]*>\s*", "i").replace_all(&s, |m| {
        let mark = match &*m.get(1).to_lowercase() {
            "chorus" => "®:",
            "bridge" => "B:",
            "prechorus" => "Pre-Chorus",
            _ => "",
        };
        format!("\n\n{mark}\n")
    });
    let s = re!("</(verse|chorus|bridge|prechorus)>", "i").sub(&s, "\n\n");
    let s = re!(r"\s*</repeat>", "i").sub(&re!("<repeat[^>]*>", "i").sub(&s, "/: "), " :/");
    let marked = re!("<chord>(.*?)</chord>", "is").replace_all(&s, |m| format!("\x01{}\x01", chords(m.get(1))));

    let mut by: Vec<Value> = list(&d["info"]).into_iter().filter(|i| matches!(i["type"].as_str(), Some("wordsandmusic" | "words" | "music")) && !text(&i["value"]).starts_with("Kresťanské")).collect();
    if by.iter().any(|i| !js::truthy(&i["virtual"])) {
        by.retain(|i| !js::truthy(&i["virtual"]));
    }
    // "Wade, John Francis (circa 1710-1786)" → "John Francis Wade"
    let name = |i: &Value| {
        let v = i.get("value").filter(|v| !v.is_null()).ok_or(format!("Cannot read properties of {} (reading 'replace')", if i.get("value").is_some() { "null" } else { "undefined" }))?;
        let turned = re!(r"^([^,]+), ([^,(]+?)\s*\([^)]*\d{4}[^)]*\)$", "u").replace(&js::text_of(v), |m| format!("{} {}", m.get(2), m.get(1)));
        Ok(re!(r"\s*\([^)]*\d{4}[^)]*\)$", "u").sub(&turned, "").to_string())
    };
    let video = list(&d["files"]).iter().find(|f| f["type"] == "video" && !js::truthy(&f["virtual"]) && f["video_details"]["type"] == "youtube").map_or(String::new(), |f| text(&f["video_details"]["id"]));
    Ok(Scrape {
        title: text(&d["title"]),
        artist: names(by.iter().map(name).collect::<Result<Vec<_>, String>>()?),
        ir: marked_to_ir(&strip_tags(&marked)),
        confidence: 0.95,
        // a song in the app may say 18: the same chords sound right at 6
        capo: js::number_of(&d["capo"]) as i64 % 12,
        youtube: if re!(r"^[\w-]{11}$").test(&video) { watch(&video) } else { String::new() },
        slovak: true,
    })
}

/// The number of the song in an address of the app: #songinfo?song_id=63339, song.html?song_id=63339, /gloria-i63339.
fn worship_id(url: &str) -> &str {
    re!(r"[?&]song_id=(\d+)").find(url).or_else(|| re!(r"-i(\d+)(?:$|[?#])").find(url)).map_or("", |m| m.get(1))
}
async fn fetch_worship(url: &str) -> Result<Result<Scrape, String>, String> {
    let id = worship_id(url);
    if id.is_empty() {
        return Ok(Err("Tento odkaz nevedie na jednu pieseň. Otvor ju vo Worship Leader a skopíruj adresu, v ktorej je song_id.".into()));
    }
    let page = fetch_page(&format!("https://songs.worshipleaderapp.com/api/get?id={id}"), 25_000).await?;
    if page.status >= 400 {
        return Ok(Err(format!("Worship Leader vrátil chybu {}.", page.status)));
    }
    let all = js::parse(&page.text()).ok_or_else(|| js::json_error(&page.text()))?;
    if all.is_null() {
        return Err("Cannot destructure property 'data' of 'JSON.parse(...)' as it is null.".into());
    }
    let song = if all["data"].is_array() { &all["data"][0] } else { &all["data"] };
    Ok(if js::truthy(&song["title"]) { Ok(read_worship(song)?) } else { Err(format!("Pieseň {id} Worship Leader nemá.")) })
}

fn scrape_generic(html: &str) -> Scrape {
    let text = match re!(r"<pre[^>]*>(.*?)</pre>", "is").find(html) {
        Some(pre) => decode_entities(&strip_tags(pre.get(1))),
        None => {
            let clean = br_to_newline(&re!(r"<(script|style)[^>]*>.*?</\1>", "is").sub(html, ""));
            decode_entities(&strip_tags(&re!(r"</(p|div|li|h[1-6])>", "i").sub(&clean, "\n")))
        }
    };
    let (title, artist) = split_title_artist(&re!(r"\s*[|-].*$", "s").sub(&title_of(html), ""), false);
    Scrape { title, artist, ir: plaintext_to_ir(&text), confidence: 0.4, ..Default::default() }
}

const SOURCES: [(&str, &str); 8] = [
    ("supermusic", "supermusic"),
    ("4334.sk", "4334"),
    ("proscholy", "proscholy"),
    ("mladeznickyspevnik", "mladeznicky"),
    ("brnkni", "brnkni"),
    ("pisnicky-akordy", "pisnicky"),
    ("worshipleaderapp", "worship"),
    ("ultimate-guitar", "ultimate"),
];
fn host(url: &str) -> String {
    Url::parse(url).ok().and_then(|u| u.host_str().map(str::to_lowercase)).unwrap_or_default()
}
fn detect_source(url: &str) -> &'static str {
    let h = host(url);
    SOURCES.iter().find(|s| h.contains(s.0)).map_or("generic", |s| s.1)
}
/// English tab sites write B for B natural; there it becomes H.
const ENGLISH: [&str; 9] = ["ultimate-guitar", "e-chords", "azchords", "chordie", "guitaretab", "songsterr", "tabs4acoustic", "chordu", "cowboylyrics"];

/// Reads a song from a page given as HTML; the address says which reader and which B.
fn scrape(html: &str, url: &str) -> Result<Scrape, String> {
    Ok(match detect_source(url) {
        "supermusic" => scrape_supermusic(html),
        "4334" => scrape_4334(html)?,
        "proscholy" => scrape_proscholy(html),
        "mladeznicky" => scrape_mladeznicky(html),
        "brnkni" => scrape_brnkni(html),
        "pisnicky" => scrape_pisnicky(html),
        _ => scrape_generic(html),
    })
}
fn song_from(out: &Scrape, url: &str) -> Result<Song, String> {
    let lyrics: Vec<&str> = out.ir.iter().flat_map(|l| if let Ir::Lyric(s) = l { &s[..] } else { &[] }).map(|s| &*s.text).collect();
    let slovak_site = matches!(detect_source(url), "supermusic" | "4334" | "proscholy" | "mladeznicky" | "brnkni" | "pisnicky");
    let english = !out.slovak && (ENGLISH.iter().any(|e| host(url).contains(e)) || (!slovak_site && detect_language(&lyrics.join(" ")) == "en"));
    let (meta, body) = strip_song_meta(&render_ir(&out.ir, english));
    Ok(Song { title: out.title.clone(), artist: out.artist.clone(), content: format_final(&body, false)?, capo: if out.capo != 0 { out.capo } else { meta.capo }, youtube: out.youtube.clone() })
}

/// A page that asks the browser to prove work before it shows the song.
fn challenged(html: &str) -> bool {
    re!(r"_sm_verified=|/js/smc\.js|proof.of.work|challenge-platform|cf-chl-|challenges\.cloudflare\.com", "i").test(html)
}

/// Fetches the page and reads the song from it, or says why not.
pub async fn song_from_url(url: &str) -> Result<Song, String> {
    let (song, found) = read_url(url).await.unwrap_or_else(|e| Err(format!("Stránka neodpovedá ({e}).")))?;
    if !found || js::trim(&song.content).is_empty() {
        return Err("Na stránke sa nenašla pieseň.".into());
    }
    Ok(song)
}
/// The song and whether the reader found any line; the outer Err is what JavaScript threw.
async fn read_url(url: &str) -> Result<Result<(Song, bool), String>, String> {
    if detect_source(url) == "worship" {
        return Ok(match fetch_worship(url).await? {
            Ok(read) => Ok((song_from(&read, url)?, !read.ir.is_empty())),
            Err(e) => Err(e),
        });
    }
    let page = fetch_page(url, 25_000).await?;
    let html = page.text();
    let song = if page.status >= 400 || html.is_empty() {
        None
    } else {
        let read = scrape(&html, &page.url)?;
        Some((song_from(&read, &page.url)?, !read.ir.is_empty(), read.confidence))
    };
    // a song's own page may carry Cloudflare's script too: it is a challenge only when the song is not there
    if song.as_ref().is_none_or(|s| s.2 <= 0.4) && challenged(&html) {
        let h = host(url);
        return Ok(Err(format!("{} ukáže pieseň len prehliadaču. Otvor ju, skopíruj text s akordmi a vlož ho do Textu.", h.strip_prefix("www.").unwrap_or(&h))));
    }
    Ok(song.map(|s| (s.0, s.1)).ok_or_else(|| format!("Stránka vrátila chybu {}.", page.status)))
}

struct Video {
    id: String,
    title: String,
    channel: String,
}
/// The videos of a YouTube search page, in its order; None when a name in it is not JSON.
fn youtube_results(page: &str) -> Option<Vec<Video>> {
    let text = |m: Option<js::Found>| m.map_or(Some(String::new()), |m| serde_json::from_str::<String>(&format!("\"{}\"", m.get(1))).ok());
    let mut out = vec![];
    for piece in page.split(r#""videoRenderer":{"videoId":""#).skip(1) {
        let id = js::slice16(piece, 0, 11);
        let title = text(re!(r#""title":\{"runs":\[\{"text":"((?:[^"\\]|\\.)*)""#).find(piece))?;
        if !re!(r"^[\w-]{11}$").test(id) || title.is_empty() {
            continue;
        }
        let mut channel = text(re!(r#""ownerText":\{"runs":\[\{"text":"((?:[^"\\]|\\.)*)""#).find(piece))?;
        if channel.is_empty() {
            channel = text(re!(r#""longBylineText":\{"runs":\[\{"text":"((?:[^"\\]|\\.)*)""#).find(piece))?;
        }
        out.push(Video { id: id.into(), title, channel });
    }
    Some(out)
}

/// Is the video this song? Every word of the title is in the video's name (one may be missing from a long title), and
/// a word of the artist in its name or channel. Without an artist no video fits.
fn video_fits(v: &Video, title: &str, artist: &str) -> bool {
    let name = tokens(&v.title);
    let want = tokens(title);
    if want.is_empty() || want.iter().filter(|w| !name.contains(w)).count() > (want.len() > 4) as usize {
        return false;
    }
    let have = tokens(&format!("{} {}", v.title, v.channel));
    tokens(artist).iter().any(|w| w.len() >= 3 && have.contains(w))
}

/// The first video of a search that fits the song, or "" when none of them does.
pub async fn youtube_search(title: &str, artist: &str) -> String {
    let q = format!("{artist} {title}");
    let q = js::trim(&q);
    if q.is_empty() {
        return String::new();
    }
    let Ok(page) = fetch_page(&format!("https://www.youtube.com/results?search_query={}", js::encode_uri_component(q)), 15_000).await else { return String::new() };
    let found = youtube_results(&page.text()).unwrap_or_default();
    found.iter().take(10).find(|v| video_fits(v, title, artist)).map_or(String::new(), |v| watch(&v.id))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::import::format::format_final;
    use serde_json::json;

    fn plain(s: &Scrape) -> String {
        format_final(&render_ir(&s.ir, false), false).unwrap()
    }

    #[test]
    fn mladeznicky_keeps_the_part_of_a_chord_in_sup() {
        let chord = |root: &str, sup: &str| format!("<strong><span>[</span>{root}<sup>{sup}</sup><span>]</span></strong>");
        let html = format!(r#"<h1 id="category">Dobrá novina</h1><div class="accord">{}Dobrá {}šťastná {}ho{}dina</div>"#, chord("D", ""), chord("f", "#"), chord("a", "7"), chord("C", "dim"));
        let out = render_ir(&scrape_mladeznicky(&html).ir, false);
        assert_eq!(out.split('\n').next().unwrap().split_whitespace().collect::<Vec<_>>(), ["D", "F#m", "Am7", "Cdim"]);
    }
    #[test]
    fn mladeznicky_gives_stanzas_without_the_original_key_the_numbers_or_a_fingering() {
        let html = r#"<h1 id="category">Pieseň</h1><div class="accord">
<span>(orig in F)</span><br />
<span>1. <strong><span>[</span>D<sup></sup><span>]</span></strong>Prvá sloha prvý riadok</span><br />
<span>&nbsp;&nbsp;&nbsp;&nbsp;prvá sloha druhý riadok</span><br />
<span>2. Druhá sloha prvý riadok</span><br />
<span>&nbsp;&nbsp;&nbsp;&nbsp;druhá sloha druhý riadok</span><br />
<span>Cdim</span><br />
<span>&nbsp;&nbsp;&nbsp;= xx2323</span><br />
</div>"#;
        assert_eq!(plain(&scrape_mladeznicky(html)), "D\nPrvá sloha prvý riadok\nprvá sloha druhý riadok\n\nDruhá sloha prvý riadok\ndruhá sloha druhý riadok");
    }

    fn worship(xml: &str, more: Value) -> Scrape {
        let mut d = json!({ "title": "Pieseň", "lang": "sk", "songkey": "D", "songxml": xml });
        d.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
        read_worship(&d).unwrap()
    }
    #[test]
    fn worship_leader_reads_the_song_number_from_every_address_the_app_makes() {
        for (url, id) in [("#songinfo?song_id=63339&set_id=", "63339"), ("song.html?song_id=63339", "63339"), ("gloria-i63339", "63339"), ("#page-set-view?set_id=5", "")] {
            assert_eq!(worship_id(&format!("https://songs.worshipleaderapp.com/{url}")), id);
        }
    }
    #[test]
    fn worship_leader_puts_chords_over_the_syllables_marks_the_chorus_and_its_repeats() {
        let s = worship(" <chorus><chord>D</chord>Glór<chord>G</chord>ia, <chord>A</chord>glóri<chord>D</chord>a<br />\n</chorus> <verse><chord>Em</chord>my Ťa chválime,<br />\n<chord>A4</chord>sláva<br />\n</verse> <chorus> Glória, glória<br />\n</chorus> <verse>Ježiš, Spasiteľ náš<br />\nBaránok Boží</verse>", json!({}));
        assert_eq!(plain(&s), "   D   G   A    D\n®: Glória, glória\n\nEm\nmy Ťa chválime,\nA4\nsláva\n®\n\nJežiš, Spasiteľ náš\nBaránok Boží");
    }
    #[test]
    fn worship_leader_writes_b_and_h_the_slovak_way_from_any_of_the_apps_spellings() {
        for (chords, key, lang, out) in [
            ("F,B&amp;,Gm/B&amp;", "F", "sk", "F B Gm/B"),
            ("F,C,B", "F", "sk", "F C B"),
            ("D,Bm,A", "D", "sk", "D Hm A"),
            ("G,G/B", "G", "en", "G G/H"),
            ("Hm,B", "D", "sk", "Hm B"),
            ("DmG,(A),D Em C", "C", "sk", "Dm G A D Em C"),
        ] {
            let xml: String = chords.split(',').map(|c| format!("<chord>{c}</chord>la ")).collect();
            let text = plain(&worship(&format!("<verse>{xml}</verse>"), json!({ "songkey": key, "lang": lang })));
            assert_eq!(text.split('\n').next().unwrap().split_whitespace().collect::<Vec<_>>().join(" "), out);
        }
    }
    #[test]
    fn worship_leader_takes_the_authors_the_capo_and_the_songs_own_video() {
        let old = json!({ "type": "wordsandmusic", "value": "Wade, John Francis (circa 1710-1786)", "virtual": 1 });
        let s = worship("<verse>la</verse>", json!({
            "info": [{ "type": "wordsandmusic", "value": "BCC Worship" }, { "type": "wordsandmusic", "value": "Janka Šinková" }, old],
            "files": [{ "type": "video", "virtual": 1, "video_details": { "type": "youtube", "id": "aaaaaaaaaaa" } }, { "type": "video", "video_details": { "type": "youtube", "id": "in0SMYdZXs0" } }],
            "capo": 3,
        }));
        assert_eq!((&*s.artist, s.capo, &*s.youtube), ("BCC Worship, Janka Šinková", 3, "https://www.youtube.com/watch?v=in0SMYdZXs0"));
        let s = worship("<verse>la</verse>", json!({ "info": [old], "capo": 18 }));
        assert_eq!((&*s.artist, s.capo, &*s.youtube), ("John Francis Wade", 6, ""));
    }

    #[test]
    fn s4334_keeps_the_chord_before_the_first_word_the_artist_and_what_is_sung_twice() {
        let chord = |c: &str, words: &str| {
            let words = if words.is_empty() { String::new() } else { format!(r#"<span class="chwp-words">{words}</span>"#) };
            let (empty, c) = if c.is_empty() { (" chwp-empty-chord", "&nbsp;") } else { ("", c) };
            format!(r#"<span class="chwp-chord-lyrics-wrapper"><span class="chwp-chord-wrapper"><span class="chwp-chord{empty}">{c}&nbsp;</span></span><span class="chwp-lyrics">{words}</span></span>"#)
        };
        let row = |inner: String, left: String| format!(r#"<div class="chwp-lyrics-row-wrapper "><div class="chwp-lyrics-row-side chwp-side-left">{left}</div><div class="chwp-lyrics-row">{inner}</div></div>"#);
        let note = |t: &str| format!(r#"<span class="chwp-comment"> {t}<br></span>"#);
        let html = [
            r#"<h1>Dávam všetko</h1><div class="entry-meta"><a href="https://4334.sk/umelci/rieka-zivota/">Rieka Života</a></div><div class="chordwp-container">"#.to_string() + "\n",
            note("1:"), row(chord("", "Dnes&nbsp;chcel&nbsp;") + &chord("D", "dať"), chord("G", "")), row(chord("", "čo&nbsp;mám"), String::new()), "\n".into(),
            note("chorus: 2x"), row(chord("e", "Dám&nbsp;") + &chord("G", "všetko"), String::new()), row(chord("C", "tebe"), String::new()), note("1"), note("chorus 2x"), "</div>".into(),
        ].concat();
        let s = scrape_4334(&html).unwrap();
        assert_eq!(s.artist, "Rieka Života");
        assert_eq!(plain(&s), "   G          D\n1. Dnes chcel dať\nčo mám\n\n      Em  G\n®: /: Dám všetko\nC\ntebe :/\n1.\n®");
    }

    #[test]
    fn reads_each_video_of_a_search_page_with_its_name_and_channel() {
        let page = r#""videoRenderer":{"videoId":"ATzOE3-6BAY","thumbnail":{},"title":{"runs":[{"text":"Kapucíni\u0026Stanley -Milión žien.mpg"}]},"longBylineText":{"runs":[{"text":"Gabriela Š."}]}}"#;
        let found = youtube_results(page).unwrap();
        assert_eq!((found.len(), &*found[0].id, &*found[0].title, &*found[0].channel), (1, "ATzOE3-6BAY", "Kapucíni&Stanley -Milión žien.mpg", "Gabriela Š."));
    }
    #[test]
    fn takes_a_video_only_with_the_song_in_its_name_and_the_artist_in_its_name_or_channel() {
        for (name, channel, title, artist, fits) in [
            ("Kapucíni&Stanley -Milión žien.mpg", "", "Milión žien", "Kapucíni & Stanley", true),
            ("Údel", "Kapucíni a Stanley", "Šaman", "Kapucíni & Stanley", false),
            ("Pokáč - 26 (oficiální video)", "Pokáč", "26", "Pokáč", true),
            ("26 let", "Kabát", "26", "Pokáč", false),
            // the title only in the channel's name, or no artist to check, is not this song
            ("Najkrajšie piesne", "Milión žien Kapucíni", "Milión žien", "Kapucíni & Stanley", false),
            ("Kapucíni&Stanley -Milión žien.mpg", "", "Milión žien", "", false),
        ] {
            assert_eq!(video_fits(&Video { id: "x".into(), title: name.into(), channel: channel.into() }, title, artist), fits, "{name}");
        }
    }
}

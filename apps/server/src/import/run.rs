//! One import run: text, photos of a songbook, links or a file in, songs „na kontrolu“ out, with progress told as it
//! goes. An import never makes a finished public song: each one is a draft its owner looks over in the editor.
//! A song the songbook has without chords gets the chords instead; one that has them is left alone.
use std::any::Any;
use std::collections::HashSet;
use std::panic::{AssertUnwindSafe, catch_unwind};

use futures_util::future::join_all;
use serde::Serialize;

use crate::auth::{User, can_edit};
use crate::edit::{SongEdit, save_song};
use crate::ev::File;
use crate::import::audio::{AudioSong, is_audio_file, is_audio_url, read_photo, submit_file, submit_link, wait_audio};
use crate::import::bars::{bar_problems, bars_summary};
use crate::import::chords::{detect_difficulty, detect_language, is_chord_line, render_ir};
use crate::import::format::format_final;
use crate::import::photo::{join_photos, starts_mid_song};
use crate::import::sources::{song_from_url, youtube_search};
use crate::import::text::{clean_title, extract_upload_meta, plaintext_to_ir, split_known_titles, split_songs, strip_song_meta, take_fields, title_key, title_looks_truncated};
use crate::shared::engine::lyrics_of;
use crate::song_notes::{clean_abc, notes_of, save_notes};
use crate::song_sources::{Source, save_source};
use crate::{db, js, re};

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(tag = "status", rename_all = "lowercase")]
pub enum Event {
    Progress { label: String },
    Info { label: String },
    Saved { id: i64, title: String, artist: Option<String> },
    Duplicate { id: i64, title: String },
    Source { id: i64, title: String, source: String },
    Updated { id: i64, title: String },
    Error { error: String },
    Complete { saved: usize },
}

pub enum Input {
    Text(String),
    Link(Vec<String>),
    File(File),
    /// and who sings the songs, for a songbook of one performer, which does not print it at each song
    Photo(Vec<File>, String),
}
pub struct Options {
    pub private: bool,
    pub youtube: bool,
    pub category: String,
    pub source: String,
}

#[derive(Default)]
struct Draft {
    title: String,
    artist: String,
    content: String,
    capo: i64,
    difficulty: Option<String>,
    youtube: String,
    no_search: bool,
    tags: Vec<String>,
    abc: String,
    category: String,
    source: String,
}

/// What a panic said, as `e.message` of an exception.
pub fn message(p: Box<dyn Any + Send>) -> String {
    p.downcast::<String>().map_or_else(|p| p.downcast::<&str>().map_or_else(|_| "?".into(), |s| s.to_string()), |s| *s)
}
/// Saving panics when it fails; here the person is told why and the import goes on.
fn attempt<T>(nr: &str, f: impl FnOnce() -> T) -> Result<T, Event> {
    catch_unwind(AssertUnwindSafe(f)).map_err(|p| Event::Error { error: format!("{nr}Uloženie zlyhalo: {}", message(p)) })
}

fn author_of(text: &str) -> String {
    let who = re!(r"^autor\s*:\s*(.+)$", "im").find(text).map_or(String::new(), |m| fold(m.get(1)));
    who.split(|c: char| !c.is_ascii_alphanumeric()).filter(|w| !w.is_empty()).collect::<Vec<_>>().join(" ")
}
/// without zero-width joiners and soft hyphens, which some songs have inside words
fn fold(s: &str) -> String {
    js::fold(&s.replace(|c| matches!(c, '\u{200b}'..='\u{200f}' | '\u{2060}' | '\u{feff}' | '\u{ad}'), ""))
}
fn lyric_words(lyrics: &str) -> Vec<String> {
    let sung: Vec<&str> = lyrics.split('\n').filter(|l| !(l.contains(':') && re!(r"^(autor|hudba|text)\s*:", "i").test(js::trim(l)))).collect();
    fold(&sung.join(" ")).split(|c: char| !c.is_ascii_alphanumeric()).filter(|w| w.len() >= 2).map(str::to_string).collect()
}
/// The pairs of words next to each other; the words themselves when one of the songs has only a few.
fn pairs(words: &[String], single: bool) -> HashSet<(&str, &str)> {
    if single { words.iter().map(|w| (&**w, "")).collect() } else { words.windows(2).map(|w| (&*w[0], &*w[1])).collect() }
}

/// Finds the same song already in the database: distinguishes different songs with the same or numbered title
/// ("František", "Fotky", "Rock and roll 2", "Žalm 51") by lyrics and author, while catching copies under
/// another artist or a slightly different title (e.g. "Verný Boh", "Reckless Love / Nekonečná láska").
fn existing(title: &str, artist: &str, content: &str) -> Option<(i64, String)> {
    let (tk, ak, author, words) = (title_key(title), title_key(artist), author_of(content), lyric_words(&lyrics_of(content)));
    let mut best: Option<(i64, String, f64)> = None;
    let rows = db::all("SELECT id, title, artist, lyrics, content, public FROM songs ORDER BY public DESC, views DESC, id", [], |r| {
        Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, Option<String>>(2)?, r.get::<_, String>(3)?, r.get::<_, String>(4)?, r.get::<_, i64>(5)?))
    });
    for (id, name, by, lyrics, content, public) in rows {
        if !author.is_empty() {
            let its = author_of(&content);
            if !its.is_empty() && its != author {
                continue;
            }
        }
        let same_title = !tk.is_empty() && title_key(&name) == tk;
        let its = lyric_words(&lyrics);
        let (mut jaccard, mut overlap, mut least) = (0.0, 0.0, 0);
        if !words.is_empty() && !its.is_empty() {
            let single = words.len() < 6 || its.len() < 6;
            let (a, b) = (pairs(&words, single), pairs(&its, single));
            let shared = a.intersection(&b).count();
            least = a.len().min(b.len());
            jaccard = shared as f64 / (a.len() + b.len() - shared) as f64;
            overlap = shared as f64 / least as f64;
        }
        let fits = if same_title {
            let stub = (words.len() < 4 || its.len() < 4) && title_key(by.as_deref().unwrap_or("")) == ak;
            stub || jaccard >= 0.35 || (least >= 8 && overlap >= 0.65 && jaccard >= 0.25)
        } else {
            least >= 15 && jaccard >= 0.55
        };
        let score = if public != 0 { 2.0 } else { 0.0 } + same_title as i64 as f64 + jaccard;
        if fits && best.as_ref().is_none_or(|b| score > b.2) {
            best = Some((id, name, score));
        }
    }
    best.map(|b| (b.0, b.1))
}

fn has_chords(content: &str) -> bool {
    content.split('\n').any(|l| !js::trim(l).is_empty() && is_chord_line(l))
}

/// windows-1250 from 0x80 up, as TextDecoder reads it
const CP1250: [u16; 128] = [
    0x20ac, 0x81, 0x201a, 0x83, 0x201e, 0x2026, 0x2020, 0x2021, 0x88, 0x2030, 0x160, 0x2039, 0x15a, 0x164, 0x17d, 0x179, 0x90, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x98, 0x2122, 0x161, 0x203a, 0x15b, 0x165,
    0x17e, 0x17a, 0xa0, 0x2c7, 0x2d8, 0x141, 0xa4, 0x104, 0xa6, 0xa7, 0xa8, 0xa9, 0x15e, 0xab, 0xac, 0xad, 0xae, 0x17b, 0xb0, 0xb1, 0x2db, 0x142, 0xb4, 0xb5, 0xb6, 0xb7, 0xb8, 0x105, 0x15f, 0xbb, 0x13d, 0x2dd, 0x13e, 0x17c,
    0x154, 0xc1, 0xc2, 0x102, 0xc4, 0x139, 0x106, 0xc7, 0x10c, 0xc9, 0x118, 0xcb, 0x11a, 0xcd, 0xce, 0x10e, 0x110, 0x143, 0x147, 0xd3, 0xd4, 0x150, 0xd6, 0xd7, 0x158, 0x16e, 0xda, 0x170, 0xdc, 0xdd, 0x162, 0xdf,
    0x155, 0xe1, 0xe2, 0x103, 0xe4, 0x13a, 0x107, 0xe7, 0x10d, 0xe9, 0x119, 0xeb, 0x11b, 0xed, 0xee, 0x10f, 0x111, 0x144, 0x148, 0xf3, 0xf4, 0x151, 0xf6, 0xf7, 0x159, 0x16f, 0xfa, 0x171, 0xfc, 0xfd, 0x163, 0x2d9,
];
/// Text in a file is UTF-8, or an old Windows export in CP1250.
fn decode_text(bytes: &[u8]) -> String {
    match std::str::from_utf8(bytes) {
        Ok(s) => s.strip_prefix('\u{feff}').unwrap_or(s).into(),
        Err(_) => bytes.iter().map(|b| if *b < 128 { *b as char } else { char::from_u32(CP1250[*b as usize - 128] as u32).expect("CP1250") }).collect(),
    }
}
/// The name of a file without its ending.
fn stem(name: &str) -> String {
    re!(r"\.[^.]+$").sub(name, "")
}

struct Run<'a> {
    user: &'a User,
    opt: &'a Options,
    tell: &'a mut dyn FnMut(Event),
    saved: usize,
}
/// The whole import. Err is what an exception outside of saving said; no `Complete` came then.
pub async fn run_import(user: &User, input: Input, opt: &Options, tell: &mut dyn FnMut(Event)) -> Result<(), String> {
    let mut run = Run { user, opt, tell, saved: 0 };
    match input {
        Input::Text(text) => run.songs(&text, "", false).await?,
        Input::Photo(files, artist) => run.photos(&files, js::trim(&artist)).await?,
        Input::File(file) => run.file(&file).await?,
        Input::Link(urls) => run.links(urls).await?,
    }
    let saved = run.saved;
    tell(Event::Complete { saved });
    Ok(())
}

impl Run<'_> {
    fn info(&mut self, label: String) {
        (self.tell)(Event::Info { label });
    }
    fn progress(&mut self, label: String) {
        (self.tell)(Event::Progress { label });
    }
    fn error(&mut self, error: String) {
        (self.tell)(Event::Error { error });
    }

    /// The last steps of every source: a clean title, no copies, a YouTube link, saved as a draft.
    async fn finish(&mut self, d: Draft, nr: &str) {
        let title = Some(js::trim(&clean_title(&d.title)).to_string()).filter(|t| !t.is_empty()).unwrap_or("Bez názvu".into());
        let mut artist = js::trim(&d.artist);
        if title_looks_truncated(&title) {
            return self.error(format!("{nr}Preskočený rozbitý názov: {title}"));
        }
        if title_looks_truncated(artist) || artist.to_lowercase() == title.to_lowercase() {
            artist = "";
        }
        // only tags the songbook has: a tag is a choice of the choir, not a word an import makes up
        let names: Vec<String> = db::all("SELECT name FROM tags", [], |r| r.get(0));
        let (mut tags, mut unknown): (Vec<String>, Vec<&str>) = (vec![], vec![]);
        for t in &d.tags {
            match names.iter().rfind(|n| n.to_lowercase() == t.to_lowercase()) {
                Some(n) if tags.contains(n) => {}
                Some(n) => tags.push(n.clone()),
                None => unknown.push(t),
            }
        }
        if !unknown.is_empty() {
            self.info(format!("{nr}{title}: tagy, ktoré Partsheet nemá, vynechané: {}", unknown.join(", ")));
        }

        // only categories the database knows
        let raw = js::trim(if d.category.is_empty() { &self.opt.category } else { &d.category });
        let category = db::all("SELECT name FROM categories", [], |r| r.get::<_, String>(0)).into_iter().rfind(|c| !raw.is_empty() && c.to_lowercase() == raw.to_lowercase());
        if !raw.is_empty() && category.is_none() {
            self.info(format!("{nr}{title}: neznáma kategória „{raw}“, použitá predvolená"));
        }
        let source = js::trim(if d.source.is_empty() { &self.opt.source } else { &d.source });
        let capo = d.capo.clamp(0, 11);
        let by = &*self.user.name;
        let book = Source { source, title: &title, artist: Some(artist).filter(|a| !a.is_empty()), capo, content: &d.content, by };

        if let Some((id, old_title)) = existing(&title, artist, &d.content) {
            struct Old {
                artist: Option<String>,
                content: String,
                public: bool,
                difficulty: Option<String>,
                youtube: Option<String>,
                nsfw: bool,
                owner: Option<i64>,
            }
            let old = db::one("SELECT artist, content, public, difficulty, youtube, nsfw, owner_id FROM songs WHERE id = ?", [id], |r| {
                Ok(Old { artist: r.get(0)?, content: r.get(1)?, public: r.get::<_, i64>(2)? == 1, difficulty: r.get(3)?, youtube: r.get(4)?, nsfw: r.get::<_, i64>(5)? == 1, owner: r.get(6)? })
            }).expect("song");
            let adds = !has_chords(&old.content) && has_chords(&d.content);
            if adds && can_edit(Some(self.user), old.owner) {
                let youtube = match old.youtube.filter(|y| !y.is_empty()) {
                    Some(y) => y,
                    None => self.video(&d, &title, artist, nr).await,
                };
                self.progress(format!("💾 {nr}Dopĺňam akordy — {old_title}"));
                let user = self.user;
                let saved = attempt(nr, || {
                    let mut all = db::all("SELECT t.name FROM song_tags st JOIN tags t ON t.id = st.tag_id WHERE st.song_id = ?", [id], |r| r.get(0));
                    tags.retain(|t| !all.contains(t));
                    all.extend(tags);
                    save_song(user, &SongEdit {
                        title: old_title.clone(),
                        artist: old.artist,
                        content: d.content.clone(),
                        needs_review: true,
                        public: old.public,
                        difficulty: Some(old.difficulty.or(d.difficulty).unwrap_or_else(|| detect_difficulty(&d.content).into())),
                        instruments: db::all("SELECT i.name FROM song_instruments si JOIN instruments i ON i.id = si.instrument_id WHERE si.song_id = ?", [id], |r| r.get(0)),
                        tags: all,
                        youtube: Some(youtube).filter(|y| !y.is_empty()),
                        nsfw: old.nsfw,
                        capo,
                        category: None,
                    }, Some(id));
                    if !source.is_empty() {
                        save_source(id, &book);
                    }
                });
                if let Err(e) = saved {
                    return (self.tell)(e);
                }
                self.saved += 1;
                (self.tell)(Event::Updated { id, title: old_title.clone() });
            } else if !source.is_empty() {
                // keep the user's existing working song untouched as primary, attach the trusted book version alongside it
                save_source(id, &book);
                (self.tell)(Event::Source { id, title: old_title.clone(), source: source.into() });
            } else {
                if adds {
                    self.info(format!("{nr}{old_title}: v spevníku je bez akordov, doplniť ich môže ten, kto ju pridal, alebo správca"));
                }
                (self.tell)(Event::Duplicate { id, title: old_title.clone() });
            }
            if let Some(e) = notes(id, &old_title, &d.abc, by, nr) {
                (self.tell)(e);
            }
            return;
        }
        let youtube = self.video(&d, &title, artist, nr).await;
        self.progress(format!("💾 {nr}Ukladám — {title}"));
        let user = self.user;
        let public = !self.opt.private;
        let who = book.artist.map(str::to_string);
        let saved = attempt(nr, || {
            let id = save_song(user, &SongEdit {
                title: title.clone(),
                artist: who.clone(),
                content: d.content.clone(),
                needs_review: true,
                public,
                difficulty: Some(d.difficulty.unwrap_or_else(|| detect_difficulty(&d.content).into())),
                instruments: vec![],
                tags,
                youtube: Some(youtube).filter(|y| !y.is_empty()),
                nsfw: false,
                capo,
                category: category.map(Some),
            }, None);
            if !source.is_empty() {
                save_source(id, &book);
            }
            id
        });
        let id = match saved {
            Ok(id) => id,
            Err(e) => return (self.tell)(e),
        };
        self.saved += 1;
        (self.tell)(Event::Saved { id, title: title.clone(), artist: who });
        if let Some(e) = attempt(nr, || notes(id, &title, &d.abc, by, nr)).unwrap_or_else(Some) {
            (self.tell)(e);
        }
    }

    async fn video(&mut self, d: &Draft, title: &str, artist: &str, nr: &str) -> String {
        if re!(r"^https://(www\.)?(youtube\.com/watch\?v=|youtu\.be/)[\w-]{11}").test(&d.youtube) {
            return d.youtube.clone();
        }
        if !self.opt.youtube || d.no_search {
            return String::new();
        }
        if artist.is_empty() {
            self.info(format!("{nr}{title}: bez videa, bez interpreta sa video nedá overiť"));
            return String::new();
        }
        self.progress(format!("▶️ {nr}YouTube — {title}"));
        let found = youtube_search(title, artist).await;
        if found.is_empty() {
            self.info(format!("{nr}{title}: bez videa, žiadne z prvých na YouTube nemá v názve túto pieseň a interpreta"));
        }
        found
    }

    /// One piece of text: head (title, artist), capo and the like out, the songbook's style.
    async fn text(&mut self, chunk: &str, nr: &str, performer: &str, exact: bool) -> Result<(), String> {
        let (fields, rest) = take_fields(chunk);
        let known: Vec<String> = db::all("SELECT name FROM tags", [], |r| r.get::<_, String>(0)).iter().map(|t| t.to_lowercase()).collect();
        let head = extract_upload_meta(&rest, &known);
        let (meta, body) = strip_song_meta(&head.body);
        if js::trim(&body).is_empty() {
            self.error(format!("{nr}Preskočená pieseň bez textu: {}", head.title));
            return Ok(());
        }
        self.progress(format!("🔄 {nr}Formátujem — {}", if head.title.is_empty() { "pieseň" } else { &head.title }));
        let exact = exact || !fields.source.is_empty() || !self.opt.source.is_empty();
        let content = format_final(&render_ir(&plaintext_to_ir(&body), detect_language(&body) == "en"), exact)?;
        self.unsure_words(&content, &head.title, nr);
        let artist = [&*fields.artist, &*head.artist].into_iter().find(|a| !a.is_empty()).unwrap_or(performer).to_string();
        self.finish(Draft {
            title: head.title,
            artist,
            content,
            capo: meta.capo,
            difficulty: Some(meta.difficulty.to_string()).filter(|d| !d.is_empty()),
            youtube: fields.youtube,
            no_search: false,
            tags: fields.tags,
            abc: fields.abc,
            category: fields.category,
            source: fields.source,
        }, nr).await;
        Ok(())
    }

    /// The reader of photos and of recordings marks a word it is not sure of as [word?].
    fn unsure_words(&mut self, content: &str, title: &str, nr: &str) {
        let unsure: Vec<&str> = re!(r"\[([^\]\n]*)\?\]", "u").all(content).map(|m| js::trim(m.get(1))).map(|w| if w.is_empty() { "?" } else { w }).collect();
        if !unsure.is_empty() {
            self.info(format!("{nr}{title}: skontroluj slová, ktoré nie sú isté: {}", unsure.join(", ")));
        }
    }

    async fn songs(&mut self, raw: &str, performer: &str, exact: bool) -> Result<(), String> {
        if js::trim(raw).is_empty() {
            self.error("Prázdny text.".into());
            return Ok(());
        }
        self.progress("🔍 Hľadám piesne v texte…".into());
        let chunks = split_known_titles(&split_songs(raw), &db::all("SELECT title FROM songs", [], |r| r.get(0)));
        self.info(format!("Nájdené piesne: {}", chunks.len()));
        for (i, chunk) in chunks.iter().enumerate() {
            let nr = if chunks.len() > 1 { format!("({}/{}) ", i + 1, chunks.len()) } else { String::new() };
            self.text(chunk, &nr, performer, exact).await?;
            // the others on this one thread get their turn between two songs
            tokio::task::yield_now().await;
        }
        Ok(())
    }

    async fn recording(&mut self, job: Result<String, String>, nr: &str, name: &str, from_file: bool) {
        let read: Result<AudioSong, String> = match job {
            Ok(id) => wait_audio(&id, |label| self.progress(format!("🎧 {nr}{label}"))).await,
            Err(e) => Err(e),
        };
        let song = match read {
            Ok(song) => song,
            Err(e) => return self.error(format!("{nr}{e}")),
        };
        let title = if song.title.is_empty() { name.to_string() } else { song.title };
        if !song.note.is_empty() {
            self.info(format!("{nr}{title}: {}", song.note));
        }
        self.unsure_words(&song.content, &title, nr);
        // a recording from a file is mostly one's own song: a search would find someone else's video
        self.finish(Draft { title, artist: song.artist, content: song.content, capo: song.capo, youtube: song.youtube, no_search: from_file, ..Default::default() }, nr).await;
    }

    /// Photos are read a few at a time; the songs are saved once all are read, as one may go on to the next photo.
    async fn photos(&mut self, files: &[File], performer: &str) -> Result<(), String> {
        let n = files.len();
        self.progress(if n > 1 { format!("📷 Čítam fotky (0/{n})…") } else { "📷 Čítam fotku, trvá to asi 10 sekúnd…".into() });
        let mut texts: Vec<Option<String>> = vec![];
        for part in files.chunks(3) {
            for r in join_all(part.iter().map(read_photo)).await {
                if let Err(e) = &r {
                    let i = texts.len();
                    self.error(if n > 1 { format!("Fotka {} ({}): {e}", i + 1, files[i].name) } else { e.clone() });
                }
                texts.push(r.ok());
            }
            self.progress(format!("📷 Čítam fotky ({}/{n})…", texts.len()));
        }
        for (i, f) in files.iter().enumerate() {
            if starts_mid_song(&texts, i) {
                self.info(format!("Fotka {} ({}) sa začína uprostred piesne a jej začiatok sa neprečítal. Uloží sa zvlášť ako Pokračovanie.", i + 1, f.name));
            }
        }
        if texts.iter().any(Option::is_some) {
            let names: Vec<String> = files.iter().map(|f| stem(&f.name)).collect();
            self.songs(&join_photos(&texts, &names), performer, true).await?;
        }
        Ok(())
    }

    async fn file(&mut self, file: &File) -> Result<(), String> {
        if is_audio_file(&file.name) {
            self.progress("🎧 Posielam nahrávku…".into());
            self.recording(submit_file(file).await, "", &stem(&file.name), true).await;
        } else if file.name.to_ascii_lowercase().ends_with(".pdf") {
            self.error("PDF spevník Partsheet zatiaľ nečíta. Skopíruj z neho text piesní a vlož ho do Textu.".into());
        } else {
            self.songs(&decode_text(&file.data), "", false).await?;
        }
        Ok(())
    }

    async fn links(&mut self, all: Vec<String>) -> Result<(), String> {
        let mut urls: Vec<String> = vec![];
        for u in all {
            if !urls.contains(&u) {
                urls.push(u);
            }
        }
        if let Some(bad) = urls.iter().find(|u| !re!("^https?://", "i").test(u)) {
            self.error(format!("Neplatný odkaz: {bad}"));
            return Ok(());
        }
        // recordings take minutes: all of them are queued at once, so asus works without a pause
        let jobs = join_all(urls.iter().map(async |u| if is_audio_url(u) { Some(submit_link(u).await) } else { None })).await;
        for (i, (url, job)) in urls.iter().zip(jobs).enumerate() {
            let nr = if urls.len() > 1 { format!("({}/{}) ", i + 1, urls.len()) } else { String::new() };
            if let Some(job) = job {
                self.recording(job, &nr, "", false).await;
                continue;
            }
            self.progress(format!("🔗 {nr}Otváram odkaz…"));
            match song_from_url(url).await {
                Ok(s) => self.finish(Draft { title: s.title, artist: s.artist, content: s.content, capo: s.capo, youtube: s.youtube, ..Default::default() }, &nr).await,
                Err(e) => self.error(format!("{nr}{e}")),
            }
        }
        Ok(())
    }
}

/// Notes in ABC that came with a song: kept only when every bar fits the meter, and never over notes it has.
fn notes(id: i64, title: &str, abc: &str, by: &str, nr: &str) -> Option<Event> {
    if abc.is_empty() {
        return None;
    }
    let clean = clean_abc(abc);
    let bad = clean.as_deref().map(bar_problems).unwrap_or_default();
    let why = if clean.is_none() {
        "v zápise ABC chýba riadok K: alebo noty".into()
    } else if !bad.is_empty() {
        format!("nesedia takty: {}", bars_summary(&bad))
    } else if notes_of(id).is_some() {
        "pieseň už noty má".into()
    } else {
        save_notes(id, clean.as_deref(), by, "Z importu");
        return Some(Event::Info { label: format!("{nr}{title}: noty uložené") });
    };
    Some(Event::Info { label: format!("{nr}{title}: noty neuložené, {why}") })
}

#[cfg(test)]
mod tests {
    use super::*;
    use bytes::Bytes;
    use serde_json::{Value, json};
    use std::io::{Read, Write};

    fn text(user: &User, text: &str) -> Vec<Value> {
        run(user, Input::Text(text.into()), false)
    }
    /// What the page would hear, without the progress.
    fn run(user: &User, input: Input, private: bool) -> Vec<Value> {
        let mut out = vec![];
        let opt = Options { private, youtube: false, category: String::new(), source: String::new() };
        let rt = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
        rt.block_on(run_import(user, input, &opt, &mut |e| out.push(serde_json::to_value(e).unwrap()))).unwrap();
        out.retain(|e| e["status"] != "progress");
        out
    }
    fn titles(events: &[Value]) -> Vec<&str> {
        events.iter().filter(|e| e["status"] == "saved").map(|e| e["title"].as_str().unwrap()).collect()
    }
    fn has(events: &[Value], e: Value) {
        assert!(events.contains(&e), "{e} is not in {events:#?}");
    }
    /// The rows of a query as text, "–" for NULL.
    fn query(sql: &str) -> Vec<Vec<String>> {
        db::all(sql, [], |r| {
            (0..r.as_ref().column_count()).map(|i| {
                Ok(match r.get_ref(i)? {
                    rusqlite::types::ValueRef::Null => "–".into(),
                    rusqlite::types::ValueRef::Integer(n) => n.to_string(),
                    v => v.as_str().unwrap().to_string(),
                })
            }).collect()
        })
    }
    fn newest(columns: &str) -> Vec<String> {
        query(&format!("SELECT {columns} FROM songs WHERE id > 900000 ORDER BY id DESC LIMIT 1")).remove(0)
    }
    fn beside(name: &str) -> Value {
        std::fs::read(db::beside(name)).map_or(json!({}), |b| serde_json::from_slice(&b).unwrap())
    }

    /// Stands in for spevnik-audio: the photo's bytes say what it answers.
    fn reader() -> String {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let address = format!("http://{}", listener.local_addr().unwrap());
        std::thread::spawn(move || {
            for s in listener.incoming() {
                let (mut s, mut got) = (s.unwrap(), vec![]);
                let photo = loop {
                    let mut part = [0; 4096];
                    let n = s.read(&mut part).unwrap();
                    got.extend(&part[..n]);
                    let all = String::from_utf8_lossy(&got).to_string();
                    let Some((head, body)) = all.split_once("\r\n\r\n") else { continue };
                    let length: usize = head.to_lowercase().split_once("content-length: ").unwrap().1.lines().next().unwrap().parse().unwrap();
                    if body.len() >= length {
                        break body.to_string();
                    }
                };
                let (code, body) = match &*photo {
                    "left" => (200, json!({ "text": "# Ranná\nAutor: Ján Novák / Eva Malá\nCapo 2\n\n[G]Ráno ťa chvá[C]lim,\nve[G]čer ti spievam.\n\nR: [Em]Ty si môj [Bb]Pán,\n[G/F#]Ty si môj [G]dom[ov?].\n---\n# Večerná\n\n[Am]Slnko už [F]zapadá" })),
                    "left2" => (200, json!({ "text": "# Poludňajšia\n\n[D]Na poludnie [A]svieti slnko\n---\n# Nočná\n\n[Em]Tichá noc nad [C]krajinou" })),
                    "right" => (200, json!({ "text": "# (pokračovanie)\n\n[C]hviezdy sa [G]budia\n---\n# Posledná\n\n[D]Na konci [A]dňa" })),
                    "rest" => (200, json!({ "text": "# (pokračovanie)\n\n[E]zvyšok inej [A]piesne" })),
                    "blank" => (200, json!({ "text": "" })),
                    _ => (429, json!({ "error": "Dnes sa už prečítalo 150 fotiek, viac sa dá zajtra." })),
                };
                let body = body.to_string();
                write!(s, "HTTP/1.1 {code} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}", body.len()).unwrap();
            }
        });
        address
    }
    fn photos(names: &[&str]) -> Vec<File> {
        names.iter().map(|n| File { name: if *n == "rest" { "rest - a$&.jpg".into() } else { format!("{n}.jpg") }, kind: "image/jpeg".into(), data: Bytes::from(n.to_string()) }).collect()
    }

    /// Imports end to end on a database with the real schema, one after another: the program opens one database for
    /// its whole life, and so do its tests.
    #[test]
    fn imports_end_to_end() {
        let dir = std::env::temp_dir().join(format!("partsheet-test-{}", std::process::id()));
        std::fs::create_dir(&dir).unwrap();
        let file = dir.join("test.sqlite");
        let schema = std::fs::read_to_string("../../scripts/schema.sql").unwrap();
        rusqlite::Connection::open(&file).unwrap().execute_batch(&(schema + "INSERT INTO categories (id, name) VALUES (1, 'Duchovné'), (9, 'Ľudovky');
            INSERT INTO users (id, username, name, password_hash, created) VALUES (2, 'anna', 'Anna', '', ''), (3, 'boris', 'Boris', '', '');
            INSERT INTO tag_groups (id, slug, name, color, position) VALUES (1, 'nalada', 'Nálada', '#000', 1);
            INSERT INTO tags (id, name, group_id) VALUES (1, 'radostná', 1), (2, 'pokojná', 1);
            INSERT INTO songs (id, title, artist, category_id, owner_id, public, needs_review, created, modified, content, lyrics, views) VALUES
                (1, 'Ty si môj Pán', 'Godzone', 1, 2, 1, 0, '2026-11-01', '2026-11-01', 'G\nla', 'la', 0),
                (2, 'Bez akordov', 'Kapucíni', 1, 2, 1, 0, '2026-11-01', '2026-11-01', 'Prvý riadok\nDruhý riadok', 'Prvý riadok Druhý riadok', 0);
            INSERT INTO song_tags (song_id, tag_id) VALUES (2, 2);")).unwrap();
        // SAFETY: no other test reads the environment
        unsafe {
            std::env::set_var("PARTSHEET_DB", &file);
            std::env::set_var("PARTSHEET_AUDIO_URL", reader());
        }
        let anna = User { id: 2, username: "anna".into(), name: "Anna".into(), admin: false };
        let boris = User { id: 3, username: "boris".into(), name: "Boris".into(), admin: false };

        // saves each song of a paste as a draft, skips one the songbook has
        let events = text(&anna, "# Prvá pieseň\nAutor A\nCapo 2\nC        G\nPrvý riadok textu\n---\n# Ty si môj Pán\nGodzone\nG D\nTy si môj Pán\n---\n# Druhá\nAutor B\n[Am]Druhý [F]riadok");
        assert_eq!(titles(&events), ["Prvá pieseň", "Druhá"]);
        has(&events, json!({ "status": "duplicate", "id": 1, "title": "Ty si môj Pán" }));
        assert_eq!(events.last().unwrap(), &json!({ "status": "complete", "saved": 2 }));
        assert_eq!(query("SELECT title, artist, owner_id, public, needs_review, capo, content FROM songs WHERE id > 900000 ORDER BY id"), [
            ["Prvá pieseň", "Autor A", "2", "1", "1", "2", "C        G\nPrvý riadok textu"],
            ["Druhá", "Autor B", "2", "1", "1", "0", "Am    F\nDruhý riadok"],
        ]);
        // the overlay keeps them through the weekly sync
        assert_eq!(beside("local-songs.json").as_array().unwrap().iter().map(|e| e["title"].as_str().unwrap()).collect::<Vec<_>>(), ["Prvá pieseň", "Druhá"]);

        // keeps the capo of one song pasted without a separator
        text(&anna, "# Popoluška\nInterpret: Kapucíni & Stanley\nCapo 2\n\nG        C\nPopoluška v kúte plačká\nG        C\nslané perly ukrýva");
        assert_eq!(newest("title, artist, capo"), ["Popoluška", "Kapucíni & Stanley", "2"]);

        // keeps a private import to its owner
        run(&anna, Input::Text("# Tretia\nTretia\nCm\nTichý riadok".into()), true);
        assert_eq!(newest("title, artist, public, needs_review"), ["Tretia", "–", "0", "1"]);

        // says what is wrong instead of saving nothing quietly
        assert_eq!(text(&anna, "   "), [json!({ "status": "error", "error": "Prázdny text." }), json!({ "status": "complete", "saved": 0 })]);
        assert_eq!(run(&anna, Input::Link(vec!["ftp://x".into()]), false)[0], json!({ "status": "error", "error": "Neplatný odkaz: ftp://x" }));
        let of = |name: &str, data: &[u8]| Input::File(File { name: name.into(), kind: String::new(), data: Bytes::copy_from_slice(data) });
        assert_eq!(run(&anna, of("spevnik.pdf", b"%PDF"), false)[0]["status"], "error");

        // saves the tags the songbook has and says which it left out
        let events = text(&anna, "# Pieseň s tagmi\nInterpret: Kapucíni & Stanley\nAutor: Michal Hirko\nTagy: Radostná, alternative christian\nC\nla la");
        assert_eq!(query("SELECT t.name FROM song_tags st JOIN tags t ON t.id = st.tag_id WHERE song_id > 900000"), [["radostná"]]);
        has(&events, json!({ "status": "info", "label": "Pieseň s tagmi: tagy, ktoré Partsheet nemá, vynechané: alternative christian" }));
        // "Interpret:" is who sings it, "Autor:" who wrote it, and stays in the song
        assert!(newest("artist, content")[0] == "Kapucíni & Stanley" && newest("content")[0].contains("Autor: Michal Hirko"));

        // gives chords to a song the songbook has without them, and leaves one with chords alone
        let events = text(&anna, "# Bez akordov\nKapucíni\nTagy: radostná\nC         G\nPrvý riadok\nAm        F\nDruhý riadok\n---\n# Ty si môj Pán\nGodzone\nD\nTy si môj Pán");
        has(&events, json!({ "status": "updated", "id": 2, "title": "Bez akordov" }));
        has(&events, json!({ "status": "duplicate", "id": 1, "title": "Ty si môj Pán" }));
        assert_eq!(query("SELECT content, needs_review, public FROM songs WHERE id = 2"), [["C         G\nPrvý riadok\nAm        F\nDruhý riadok", "1", "1"]]);
        assert_eq!(query("SELECT tag_id FROM song_tags WHERE song_id = 2 ORDER BY tag_id"), [["1"], ["2"]]);
        assert_eq!(query("SELECT content FROM songs WHERE id = 1"), [["G\nla"]]);

        // lets only the owner or an admin give chords to a song
        db::write(|c| c.execute("UPDATE songs SET content = 'Prvý riadok' WHERE id = 2", []).unwrap());
        has(&text(&boris, "# Bez akordov\nKapucíni\nC\nPrvý riadok"), json!({ "status": "duplicate", "id": 2, "title": "Bez akordov" }));
        assert_eq!(query("SELECT content FROM songs WHERE id = 2"), [["Prvý riadok"]]);

        // keeps notes only when every bar fits the meter
        let good = "X:1\nM:4/4\nL:1/8\nK:G\nD2 | G2 A2 B2 c2 | d8 |]";
        let events = text(&anna, &format!("# S notami\nAnna\nC\nla la\n\n{good}\n---\n# Zlé noty\nAnna\nG\nlu lu\n\nX:1\nM:4/4\nL:1/8\nK:G\nG2 A2 B2 | c2 d2 e2 f2 g2 | d8"));
        let ids: Vec<String> = events.iter().filter(|e| e["status"] == "saved").map(|e| e["id"].to_string()).collect();
        let notes = beside("song-notes.json");
        let kept = &notes[&ids[0]];
        assert!(kept["abc"] == format!("{good}\n") && kept["by"] == "Anna" && kept["source"] == "Z importu" && notes[&ids[1]].is_null());
        has(&events, json!({ "status": "info", "label": "(2/2) Zlé noty: noty neuložené, nesedia takty: takt 2 má 5/4 namiesto 4/4" }));
        // the ABC is not left in the song's text
        assert_eq!(query(&format!("SELECT content FROM songs WHERE id = {}", ids[0])), [["C\nla la"]]);

        // reads a text file in the old Windows encoding: # štvrtok / C / život
        assert_eq!(titles(&run(&anna, of("piesen.txt", b"# \x9atvrtok\nC\n\x9eivot"), false)), ["štvrtok"]);

        // keeps different songs with the same or numbered title separate, and saves categories like Ľudovky
        let events = text(&anna, &[
            "# František\nInterpret: Kapucíni & Stanley\nAutor: Milan Majda\nDm F G\nFrantišek do boja šiel, cestou Kráľa uvidel\nčlovek múdry stál",
            "# František\nInterpret: Kapucíni & Stanley\nAutor: Jakub Patay\nD C D C\nZaprášenou planinou kráča človek sám\ns roztrhanou kapucňou",
            "# Rock and roll\nInterpret: Kapucíni & Stanley\nG C D G\nMal by si byť veľmi dobrý vravievala moja mať",
            "# Rock and roll 2\nInterpret: Kapucíni & Stanley\nG C7 D G\nBiely čierny žltý sivý alebo aj červený",
            "# A ja taká dzivočka\nKategória: Ľudovky\nC G C\nA ja taká dzivočka cingi lingi bom",
        ].join("\n---\n"));
        assert_eq!(titles(&events), ["František", "František", "Rock and roll", "Rock and roll 2", "A ja taká dzivočka"]);
        assert_eq!(newest("category_id"), ["9"]);

        // keeps an existing song as primary and attaches a book source when the same song comes from another artist
        db::write(|c| c.execute("INSERT INTO songs (id, title, artist, category_id, owner_id, public, needs_review, created, modified, content, lyrics, views) VALUES
            (50, 'Verný Boh', 'Heartbeat', 1, 2, 1, 0, '2026-11-01', '2026-11-01', 'G        D\nTy si verný Boh aj keď sa zdá že spíš\nEm       C\nTvoja láska nikdy nekončí môj Kráľ',
             'Ty si verný Boh aj keď sa zdá že spíš\nTvoja láska nikdy nekončí môj Kráľ', 50)", []).unwrap());
        let events = text(&anna, "# Verný Boh\nInterpret: Jana Zubajová\nZdroj: Godzone spevník (Chvály), s. 65\nCapo 2\n\nA        E\nTy si verný Boh aj keď sa zdá že spíš\nF#m      D\nTvoja láska nikdy nekončí môj Kráľ");
        has(&events, json!({ "status": "source", "id": 50, "title": "Verný Boh", "source": "Godzone spevník (Chvály), s. 65" }));
        assert_eq!(query("SELECT artist, content FROM songs WHERE id = 50"), [["Heartbeat", "G        D\nTy si verný Boh aj keď sa zdá že spíš\nEm       C\nTvoja láska nikdy nekončí môj Kráľ"]]);
        let book = &beside("song-sources.json")["50"][0];
        assert!(book["source"] == "Godzone spevník (Chvály), s. 65" && book["artist"] == "Jana Zubajová" && book["capo"] == 2 && book["content"].as_str().unwrap().contains("A        E"));

        // matches an existing song even when stored lyrics contain zero-width joiners
        db::write(|c| c.execute("INSERT INTO songs (id, title, artist, category_id, owner_id, public, needs_review, created, modified, content, lyrics) VALUES
            (637, 'Ješua', 'John Wilds', 1, 2, 1, 0, '2026-01-01', '2026-01-01', 'Am          F\nMôj milo\u{200d}vaný najkrajší z tisícov\nC          G\nJešua a a a a', 'Môj milo\u{200d}vaný najkrajší z tisícov\nJešua a a a a')", []).unwrap());
        let events = text(&anna, "# Ješua\nInterpret: Bdúr\nZdroj: Godzone spevník (Chvály), s. 26\n\nF          G\nMôj milovaný najkrajší z tisícov\nAm         Em\nJešua a a a a");
        has(&events, json!({ "status": "source", "id": 637, "title": "Ješua", "source": "Godzone spevník (Chvály), s. 26" }));
        assert_eq!(query("SELECT id FROM songs WHERE title = 'Ješua'"), [["637"]]);
        assert_eq!(beside("song-sources.json")["637"][0]["artist"], "Bdúr");

        // saves the songs of photos, one that goes on to the next photo as one
        let events = run(&anna, Input::Photo(photos(&["left", "right"]), "Zbor na skúšku".into()), false);
        assert_eq!(titles(&events), ["Ranná", "Večerná", "Posledná"]);
        has(&events, json!({ "status": "info", "label": "(1/3) Ranná: skontroluj slová, ktoré nie sú isté: ov" }));
        let saved = query("SELECT artist, capo, needs_review, content FROM songs WHERE title IN ('Ranná', 'Večerná') ORDER BY id");
        assert_eq!(saved[0], ["Zbor na skúšku", "2", "1", "Autor: Ján Novák / Eva Malá\n\nG           C\nRáno ťa chválim,\n  G\nvečer ti spievam.\n\n   Em        B\n®: Ty si môj Pán,\nG/F#      G\nTy si môj dom[ov?]."]);
        assert_eq!(saved[1][3], "Am       F\nSlnko už zapadá\n\nC          G\nhviezdy sa budia");

        // says which photo gave nothing and why, and reads the others
        assert_eq!(run(&anna, Input::Photo(photos(&["blank", "full"]), String::new()), false), [
            json!({ "status": "error", "error": "Fotka 1 (blank.jpg): Na fotke nie je pieseň s textom." }),
            json!({ "status": "error", "error": "Fotka 2 (full.jpg): Dnes sa už prečítalo 150 fotiek, viac sa dá zajtra." }),
            json!({ "status": "complete", "saved": 0 }),
        ]);

        // keeps a song that begins on a photo it could not read apart from the song before
        let events = run(&anna, Input::Photo(photos(&["left2", "blank", "rest"]), "Iný zbor".into()), false);
        assert_eq!(titles(&events), ["Poludňajšia", "Nočná", "Pokračovanie (rest a$&)"]);
        has(&events, json!({ "status": "info", "label": "Fotka 3 (rest - a$&.jpg) sa začína uprostred piesne a jej začiatok sa neprečítal. Uloží sa zvlášť ako Pokračovanie." }));
        assert!(!query("SELECT content FROM songs WHERE title = 'Nočná' AND artist = 'Iný zbor'")[0][0].contains("zvyšok"));

        std::fs::remove_dir_all(&dir).unwrap();
    }
}

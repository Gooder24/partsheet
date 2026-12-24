//! Songs from a recording (a YouTube or Chordify link, a sound file) and from photos: the spevnik-audio service on asus
//! works them out, Partsheet queues a job and waits. PARTSHEET_AUDIO_URL says where the service is.
use std::time::{Duration, Instant};

use serde_json::{Value, json};
use url::Url;

use crate::ev::{File, sleep};
use crate::import::chords::render_ir;
use crate::import::format::format_final;
use crate::import::net::{Page, fetch};
use crate::import::text::marked_to_ir;
use crate::{js, re};

fn base() -> String {
    std::env::var("PARTSHEET_AUDIO_URL").unwrap_or_else(|_| "http://asus:8767".into()).trim_end_matches('/').into()
}

/// The sound files the service takes (AUDIO_EXT in its analyze.py).
const AUDIO_EXT: [&str; 12] = ["mp3", "m4a", "aac", "ogg", "oga", "opus", "wav", "flac", "webm", "mp4", "amr", "3gp"];
pub fn is_audio_file(name: &str) -> bool {
    AUDIO_EXT.contains(&&*name.rsplit('.').next().unwrap_or("").to_lowercase())
}
pub fn is_audio_url(url: &str) -> bool {
    Url::parse(url).is_ok_and(|u| re!(r"(^|\.)(chordify\.net|youtube\.com|youtu\.be)$").test(u.host_str().unwrap_or("")))
}

/// `x ?? undefined` as a text
fn text(v: &Value) -> Option<String> {
    (!v.is_null()).then(|| js::text_of(v))
}
fn number(v: &Value, missing: f64) -> f64 {
    if v.is_null() { missing } else { js::number_of(v) }
}
fn body(page: &Page) -> Option<Value> {
    js::parse(&page.text())
}
/// what went wrong as the service says it, else its status
fn why(j: &Value, status: u16) -> String {
    text(&j["error"]).unwrap_or(format!("HTTP {status}"))
}

/// Queues a link. Returns the job's id, or an error to show.
pub async fn submit_link(url: &str) -> Result<String, String> {
    submit(format!("{}/jobs", base()), "application/json", js::stringify(&json!({ "url": url })).into(), 20_000).await
}
pub async fn submit_file(file: &File) -> Result<String, String> {
    submit(format!("{}/jobs?name={}", base(), js::encode_uri_component(&file.name)), "application/octet-stream", file.data.to_vec(), 120_000).await
}
async fn submit(url: String, kind: &str, data: Vec<u8>, ms: u64) -> Result<String, String> {
    let page = fetch(url, vec![], Some((kind.into(), data)), ms).await.map_err(|e| format!("Služba na nahrávky neodpovedá ({e})."))?;
    let j = body(&page).unwrap_or_default();
    match text(&j["id"]).filter(|id| page.status == 202 && !id.is_empty()) {
        Some(id) => Ok(id),
        None => Err(format!("Služba na nahrávky úlohu neprijala ({}).", why(&j, page.status))),
    }
}

pub struct AudioSong {
    pub title: String,
    pub artist: String,
    pub content: String,
    pub capo: i64,
    pub youtube: String,
    pub note: String,
}

/// Waits for the job (at most 45 minutes), telling progress every two seconds.
pub async fn wait_audio(id: &str, mut progress: impl FnMut(String)) -> Result<AudioSong, String> {
    let until = Instant::now() + Duration::from_secs(45 * 60);
    let mut fails = 0;
    while Instant::now() < until {
        match look(id, &mut progress).await {
            Ok(Some(song)) => return song,
            Ok(None) => fails = 0,
            Err(e) => {
                fails += 1;
                if fails >= 5 {
                    return Err(format!("Spojenie so službou na nahrávky sa stratilo ({e})."));
                }
            }
        }
        sleep(2000).await;
    }
    Err("Analýza nahrávky trvá priveľa, skús to znova neskôr.".into())
}
/// One look at the job: how it ended, None while it goes on, Err when the service did not say.
async fn look(id: &str, progress: &mut impl FnMut(String)) -> Result<Option<Result<AudioSong, String>>, String> {
    let page = fetch(format!("{}/jobs/{}", base(), js::encode_uri_component(id)), vec![], None, 20_000).await?;
    if !page.ok() {
        return Err(format!("HTTP {}", page.status));
    }
    let j = body(&page).ok_or_else(|| js::json_error(&page.text()))?;
    match j["state"].as_str() {
        Some("done") => return from_result(&j["result"]).map(Some),
        Some("error") => return Ok(Some(Err(format!("Analýza nahrávky zlyhala: {}", text(&j["error"]).unwrap_or("?".into()))))),
        Some("queued") => progress(format!("Čakám vo fronte ({}. v poradí)", js::show(number(&j["position"], 0.0) + 1.0))),
        _ => progress(format!("{} ({}/{})", text(&j["label"]).unwrap_or_default(), js::show(number(&j["step"], 0.0)), js::show(number(&j["total"], 5.0)))),
    }
    Ok(None)
}

/// The service writes ChordPro with Slovak B/H, and [slovo?] for a word it did not hear well; the songbook's style comes
/// from the same formatter as for text, whose own failure is the outer Err.
fn from_result(r: &Value) -> Result<Result<AudioSong, String>, String> {
    let chordpro = text(&r["chordpro"]).unwrap_or_default();
    let marked = re!(r"\[([^\]\n?]+)\]", "u").replace_all(&chordpro, |m| format!("\x01{}\x01", m.get(1)));
    let content = format_final(&render_ir(&marked_to_ir(&marked), false), true)?;
    if js::trim(&content).is_empty() {
        return Ok(Err("Z nahrávky sa nepodarilo získať text ani akordy.".into()));
    }
    let of = |key: &str| text(&r[key]).unwrap_or_default();
    Ok(Ok(AudioSong { title: of("title"), artist: of("artist"), content, capo: number(&r["capo"], 0.0) as i64, youtube: of("youtube_url"), note: of("note") }))
}

/// The text of the songs on a photo of a songbook, or an error to show.
pub async fn read_photo(file: &File) -> Result<String, String> {
    let kind = if file.kind.is_empty() { "application/octet-stream" } else { &file.kind };
    let page = fetch(format!("{}/fotka", base()), vec![], Some((kind.into(), file.data.to_vec())), 240_000).await.map_err(|e| format!("Služba na čítanie fotiek neodpovedá ({e})."))?;
    let j = body(&page).unwrap_or_default();
    if !page.ok() {
        return Err(match text(&j["error"]).filter(|e| page.status < 500 && !e.is_empty()) {
            Some(e) => e,
            None => format!("Fotku sa nepodarilo prečítať ({}). Skús to o chvíľu znova.", why(&j, page.status)),
        });
    }
    let read = text(&j["text"]).unwrap_or_default();
    if js::trim(&read).is_empty() { Err("Na fotke nie je pieseň s textom.".into()) } else { Ok(js::trim(&read).into()) }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn song(chordpro: &str, capo: i64) -> AudioSong {
        from_result(&json!({ "chordpro": chordpro, "capo": capo })).unwrap().unwrap()
    }

    #[test]
    fn knows_a_recording_link() {
        assert!(is_audio_url("https://chordify.net/chords/rods-voda") && is_audio_url("https://youtu.be/OcNqw9Xc5sg"));
        assert!(!is_audio_url("https://www.supermusic.cz/piesen.php?idpiesne=1"));
    }
    #[test]
    fn writes_the_services_chordpro_in_the_songbook_style_keeps_b_and_h() {
        let s = song("[G] [D]\n\n®:\n[G]Ježiš, si [D]Kráľ\n\n[Em]Prvá sloha [C]tu\n\n®:\n[G]Ježiš, si [D]Kráľ\n\n/: [B]Volám [H]Abba :/ 4x\n", 2);
        assert_eq!((s.capo, &*s.content), (2, "G  D\n\n   G         D\n®: Ježiš, si Kráľ\n\nEm         C\nPrvá sloha tu\n®\n\n   B     H\n/: Volám Abba :/ 4x"));
    }
    #[test]
    fn keeps_a_word_the_service_is_not_sure_of_as_a_word_and_a_chorus_sung_again_as_a_mark() {
        let s = song("[G]Ráno ti [C]spievam\n\n®:\n[D]Ty si môj [G][dom?]\n\nVečer ťa chválim\n\n®\n", 0);
        assert_eq!(s.content, "G       C\nRáno ti spievam\n\n   D         G\n®: Ty si môj [dom?]\n\nVečer ťa chválim\n®");
    }
    #[test]
    fn keeps_an_unsure_word_at_the_start_of_a_line_in_its_verse() {
        let s = song("Na konci bola [Em]svadba,\n[C][pani?] do [Em]postele", 0);
        assert_eq!(s.content, "              Em\nNa konci bola svadba,\nC          Em\n[pani?] do postele");
    }
}

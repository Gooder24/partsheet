//! Port of lib/server/import/photo.ts (the pure part: joining the texts of photos) and MAX_PHOTOS from lib/photo.ts.
//! Reading one photo over HTTP (readPhoto) lives in audio.rs next to the other calls to the audio service.
use crate::js;
use crate::re;

/// The most photos one import reads at once (lib/photo.ts).
pub const MAX_PHOTOS: usize = 20;

/// What the reader calls a song that began on the page before: "# (pokračovanie)" at the start of a text.
fn goes_on(text: &str) -> Option<usize> {
    re!(r"^#\s*\(pokračovanie\)\s*\n?", "iu").find(text).map(|m| m.get(0).len())
}

/// Does the photo start in the middle of a song whose beginning was not read (the first photo, or after null)?
pub fn starts_mid_song(texts: &[Option<String>], i: usize) -> bool {
    let here = texts.get(i).and_then(|t| t.as_deref()).unwrap_or("");
    goes_on(here).is_some() && (i == 0 || texts[i - 1].as_deref().unwrap_or("").is_empty())
}

/// A file's name as part of a title: "strana 3 - sken.jpg" must not read as a title and an artist.
fn plain_name(name: &str) -> String {
    js::one_line(&re!(r"\.\w{2,5}$").sub(name, "").replace(['-', '–', '—', ':'], " "))
}

/// The texts of photos in page order as one paste: a song that goes on from the photo before is joined to it. None is a
/// photo that was not read: what follows it does not belong to the song before it and is named after its own photo.
pub fn join_photos(texts: &[Option<String>], names: &[String]) -> String {
    let mut songs: Vec<String> = vec![];
    for (i, text) in texts.iter().enumerate() {
        let Some(text) = text else { continue };
        let alone = starts_mid_song(texts, i);
        for part in re!(r"^\s*---+\s*$", "m").split(text).into_iter().map(js::trim).filter(|p| !p.is_empty()) {
            let cut = goes_on(part);
            if let (Some(n), true) = (cut, alone) {
                let name = names.get(i).map(|s| plain_name(s)).unwrap_or_default();
                let name = if name.is_empty() { format!("fotka {}", i + 1) } else { name };
                songs.push(format!("# Pokračovanie ({name})\n{}", &part[n..]));
            } else if let (Some(n), false) = (cut, songs.is_empty()) {
                let last = songs.pop().unwrap_or_default();
                songs.push(format!("{last}\n\n{}", js::trim(&part[n..])));
            } else {
                songs.push(part.to_string());
            }
        }
    }
    songs.join("\n---\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn t(s: &str) -> Option<String> {
        Some(s.to_string())
    }

    #[test]
    fn a_song_that_goes_on_joins_the_photo_before() {
        let texts = vec![t("# Pieseň\nslová"), t("# (pokračovanie)\nďalej")];
        assert_eq!(join_photos(&texts, &[]), "# Pieseň\nslová\n\nďalej");
    }

    #[test]
    fn an_unread_photo_starts_a_new_song_named_after_its_file() {
        let texts = vec![None, t("# (pokračovanie)\nďalej")];
        let names = vec!["x".to_string(), "strana 3 - sken.jpg".to_string()];
        assert_eq!(join_photos(&texts, &names), "# Pokračovanie (strana 3 sken)\nďalej");
    }

    #[test]
    fn parts_are_separated_by_dashes() {
        let texts = vec![t("# A\na\n---\n# B\nb")];
        assert_eq!(join_photos(&texts, &[]), "# A\na\n---\n# B\nb");
    }

    #[test]
    fn plain_name_drops_extension_and_dashes() {
        assert_eq!(plain_name("strana 3 - sken.jpg"), "strana 3 sken");
    }
}

//! lib/key.ts
use super::engine;
use crate::re;

/// The key a song sounds in, read from its first chord and moved by `steps` semitones: "G", "Am", "F#m".
pub fn key_of(content: &str, steps: i64) -> Option<String> {
    let int = engine::international(content);
    for line in content.split('\n').filter(|l| engine::is_chord_line(l)) {
        for t in line.split(|c| c == ',' || crate::js::is_space(c)) {
            if let Some(m) = re!(r"^\(?([A-H](?:#|b|s(?!us))?)(m(?!aj))?").find(t) {
                // untransposed, the key stays as the song writes it (Ab, not G#)
                let root = if steps != 0 { engine::transpose_chord_token(m.get(1), steps, int) } else { m.get(1).into() };
                return Some(root + if m.at(2).is_some() { "m" } else { "" });
            }
        }
    }
    None
}
/// -5..6: the shortest way round the twelve keys.
pub fn normal_steps(steps: i64) -> i64 {
    let s = steps.rem_euclid(12);
    if s > 6 { s - 12 } else { s }
}
/// The transposition that moves a song to `key` as key_of writes it, or None when the song has no chords or never sounds
/// in that key. Major or minor does not matter: "G" finds a song that starts on Gm.
pub fn steps_to(content: &str, key: &str) -> Option<i64> {
    let root = |k: &str| k.strip_suffix('m').unwrap_or(k).to_string();
    for steps in -5..=6 {
        if root(&key_of(content, steps)?) == root(key) {
            return Some(steps);
        }
    }
    None
}

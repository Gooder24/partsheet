//! Port of lib/vystup.ts: the background of the words for a production (vMix, OBS, a switcher).

/// `vystupPozadie`: what the address asks for; the transparent one unless it names another.
pub fn pozadie(s: Option<&str>) -> &'static str {
    match s {
        Some("cierna") => "cierna",
        Some("zelena") => "zelena",
        _ => "priehladne",
    }
}

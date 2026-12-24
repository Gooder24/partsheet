//! lib/notes/tempo.ts: tempo as a word you can filter by, not only a number.
pub struct Tempo {
    pub id: &'static str,
    pub label: &'static str,
    /// beats a minute
    pub below: i64,
}
pub const TEMPOS: [Tempo; 5] = [
    Tempo { id: "pomale", label: "pomalé", below: 70 },
    Tempo { id: "mierne-pomale", label: "mierne pomalé", below: 90 },
    Tempo { id: "stredne", label: "stredné", below: 110 },
    Tempo { id: "mierne-rychle", label: "mierne rýchle", below: 130 },
    Tempo { id: "rychle", label: "rýchle", below: i64::MAX },
];
pub fn band(bpm: i64) -> &'static Tempo {
    TEMPOS.iter().find(|t| bpm < t.below).unwrap_or(&TEMPOS[4])
}
/// "70–89 úderov za minútu" for the filter's hint, from the band's place in TEMPOS.
pub fn range(i: usize) -> String {
    match i {
        0 => format!("do {}", TEMPOS[0].below - 1),
        4 => format!("od {}", TEMPOS[3].below),
        _ => format!("{}–{}", TEMPOS[i - 1].below, TEMPOS[i].below - 1),
    }
}

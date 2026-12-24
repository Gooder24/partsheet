//! Port of lib/program/typy.ts: the words a programme and a song's place are made of, and the shapes they go in.
use serde::{Deserialize, Serialize};

/// A TypeScript `as const` object: its keys and their words.
pub type Tabulka = &'static [(&'static str, &'static str)];

/// A place in worship and adoration a song fits.
pub const ROLY: Tabulka = &[("otvorenie", "otvorenie"), ("duch", "k Duchu Svätému"), ("chvala", "chvála"), ("vdaka", "vďaka"), ("poklona", "poklona"), ("odovzdanie", "odovzdanie"), ("prosba", "prosba"), ("maria", "k Panne Márii"), ("poslanie", "poslanie")];
/// A place in the Mass a song fits.
pub const CASTI: Tabulka = &[("vstup", "vstup"), ("obetovanie", "obetovanie"), ("prijimanie", "prijímanie"), ("podakovanie", "poďakovanie"), ("zaver", "záver")];
/// A part of the Ordinary: its words are the missal's.
pub const ORD: Tabulka = &[("kyrie", "Pane, zmiluj sa"), ("gloria", "Glória"), ("aleluja", "Aleluja"), ("kredo", "Krédo"), ("svaty", "Svätý"), ("otcenas", "Otče náš"), ("baranok", "Baránok")];
/// A song bound to a season is sung only in it.
pub const OBDOBIA: Tabulka = &[("advent", "advent"), ("vianoce", "Vianoce"), ("post", "pôst"), ("velka_noc", "Veľká noc"), ("duch", "Turíce"), ("cez_rok", "cez rok")];
pub const TEMY: Tabulka = &[
    ("eucharistia", "Eucharistia"), ("duch", "Duch Svätý"), ("maria", "Mária"), ("kriz", "kríž"), ("vzkriesenie", "vzkriesenie"), ("narodenie", "narodenie"), ("prichod", "príchod Pána"),
    ("milosrdenstvo", "milosrdenstvo"), ("pokanie", "pokánie"), ("dovera", "dôvera"), ("laska", "láska"), ("chvala", "chvála"), ("vdaka", "vďaka"), ("poslanie", "poslanie"), ("povolanie", "povolanie"),
    ("svetlo", "svetlo"), ("pokoj", "pokoj"), ("radost", "radosť"), ("rodina", "rodina"), ("jednota", "jednota"), ("stvorenie", "stvorenie"), ("kral", "Kristus Kráľ"), ("pastier", "dobrý pastier"),
    ("svati", "svätí"), ("modlitba", "modlitba"), ("sluzba", "služba"), ("nadej", "nádej"), ("uzdravenie", "uzdravenie"), ("krst", "krst"), ("slovo", "Božie slovo"), ("obeta", "obeta"), ("tuzba", "túžba po Bohu"),
];
pub const TYPY: Tabulka = &[("omsa", "Omša"), ("adoracia", "Adorácia"), ("vecerne", "Večerné chvály"), ("ranne", "Ranné chvály")];

pub fn je_kluc(t: Tabulka, k: &str) -> bool {
    t.iter().any(|(x, _)| *x == k)
}
/// The words of a key; "" for a key the table does not have.
pub fn popis(t: Tabulka, k: &str) -> &'static str {
    t.iter().find(|(x, _)| *x == k).map_or("", |(_, p)| p)
}
/// The lengths worship and adoration are offered in, in minutes; a Mass has none.
pub fn dlzky(typ: &str) -> &'static [i64] {
    match typ {
        "adoracia" | "vecerne" => &[30, 45, 60, 90],
        "ranne" => &[30, 45, 60],
        _ => &[],
    }
}

/// Where a song fits. `casti`, `temy` and `chvaly` go from the best fit to the last.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Zaradenie {
    pub ord: Option<String>,
    pub casti: Vec<String>,
    pub obdobia: Vec<String>,
    pub temy: Vec<String>,
    pub chvaly: Vec<String>,
    /// 1 very quiet to 5 very lively
    pub zivost: i64,
    /// fit for Mass
    pub omsa: bool,
    /// fit before the Blessed Sacrament
    pub adoracia: bool,
    /// a liturgical song, for a Mass with liturgical ones
    pub liturgicka: bool,
    pub poznamka: String,
}
/// Fields in the order lib/server/zaradenie.ts `piesne` writes them.
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Piesen {
    pub id: i64,
    pub title: String,
    pub artist: String,
    pub key: Option<String>,
    #[serde(flatten)]
    pub kam: Zaradenie,
    pub potvrdene: bool,
    pub na_kontrolu: bool,
    pub zaciatok: String,
    pub aleluja: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub zhoda: Option<i64>,
    pub dvojniky: Vec<i64>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub sukromna: bool,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub moja: bool,
}

/// What the readings of a day say: the book and the verses, and the sequence when the day has one.
#[derive(Serialize, Clone, Debug)]
pub struct Citania {
    pub c: Vec<String>,
    pub z: String,
    pub e: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sk: Option<i64>,
}
/// One day of the calendar, as the programme and its editor have it.
#[derive(Serialize, Clone, Debug)]
pub struct Den {
    pub d: String,
    /// an evening Mass with readings of its own: 24 December, Holy Thursday, the Easter Vigil
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub vecer: bool,
    pub id: String,
    pub nazov: String,
    pub stupen: String,
    pub farba: String,
    pub obdobie: String,
    pub rok: String,
    pub prikazany: bool,
    pub dalsie: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub citania: Option<Citania>,
    pub evanjelium: String,
    pub temy: Vec<String>,
}

/// Where a song fits, as its page says it: "omša (vstup, záver), advent, chvály (poklona)".
pub fn kam_sa_hodi(z: &Zaradenie) -> String {
    let v = |t: Tabulka, l: &[String]| format!(" ({})", l.iter().map(|x| popis(t, x)).collect::<Vec<_>>().join(", "));
    let mut l: Vec<String> = vec![];
    match &z.ord {
        Some(o) => l.push(format!("časť omše {}", popis(ORD, o))),
        None if z.omsa && !z.casti.is_empty() => l.push(format!("omša{}", v(CASTI, &z.casti))),
        None => {}
    }
    l.extend(z.obdobia.iter().map(|x| popis(OBDOBIA, x).to_string()));
    if !z.chvaly.is_empty() {
        l.push(format!("chvály{}", v(ROLY, &z.chvaly)));
    }
    if z.adoracia {
        l.push("adorácia".into());
    }
    if l.is_empty() { "zatiaľ na nič z omše ani chvál".into() } else { l.join(", ") }
}

/// `sklon(n, …)`: "1 pieseň", "3 piesne", "5 piesní".
pub fn sklon(n: usize, jedna: &str, dve: &str, pat: &str) -> String {
    format!("{n} {}", if n == 1 { jedna } else if (2..=4).contains(&n) { dve } else { pat })
}
/// What a programme holds, in a few words: "9 piesní, 2 čísla JKS". `l` is (kind, minutes) of each line.
pub fn suhrn(l: &[(&str, f64)], typ: &str) -> String {
    let pocet = |d: &str| l.iter().filter(|(k, _)| *k == d).count();
    let (p, j, m) = (pocet("piesen"), pocet("jks"), pocet("modlitba"));
    let minut: f64 = l.iter().fold(0.0, |a, (_, min)| a + min);
    let mut out = vec![];
    if p > 0 {
        out.push(sklon(p, "pieseň", "piesne", "piesní"));
    }
    if j > 0 {
        out.push(sklon(j, "číslo JKS", "čísla JKS", "čísel JKS"));
    }
    if m > 0 {
        out.push(sklon(m, "modlitba", "modlitby", "modlitieb"));
    }
    if typ != "omsa" {
        out.push(format!("{} minút", crate::js::show(minut)));
    }
    out.join(", ")
}

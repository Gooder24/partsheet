//! Port of lib/program/odhad.ts: where a song fits, guessed from its words, tags and tempo. A song nobody has sorted is
//! proposed by this guess until a person corrects it on its page.
use std::collections::HashSet;

use crate::js::Re;
use crate::{js, re};

use super::typy::Zaradenie;

/// The words of the Ordinary in the Slovak missal, which a sung setting may not change.
const MISAL: &[(&str, &str)] = &[
    ("gloria", "Sláva Bohu na výsostiach a na zemi pokoj ľuďom dobrej vôle. Chválime ťa, velebíme ťa, klaniame sa ti, oslavujeme ťa, vzdávame ti vďaky, lebo veľká je sláva tvoja, Pane Bože, Kráľ nebeský, Boh Otec všemohúci. Pane Ježišu Kriste, ty jednorodený Syn, Pán a Boh, Baránok Boží, Syn Otca: Ty snímaš hriechy sveta, zmiluj sa nad nami. Ty snímaš hriechy sveta, prijmi našu úpenlivú prosbu. Ty sedíš po pravici Otca, zmiluj sa nad nami. Veď len ty si Svätý, len ty si Pán, len ty si Najvyšší, Ježišu Kriste, s Duchom Svätým v sláve Boha Otca. Amen."),
    ("svaty", "Svätý, svätý, svätý Pán Boh všetkých svetov. Plné sú nebesia i zem tvojej slávy. Hosana na výsostiach. Požehnaný, ktorý prichádza v mene Pánovom. Hosana na výsostiach."),
    ("baranok", "Baránok Boží, ty snímaš hriechy sveta, zmiluj sa nad nami. Baránok Boží, ty snímaš hriechy sveta, daruj nám pokoj."),
    ("otcenas", "Otče náš, ktorý si na nebesiach, posväť sa meno tvoje, príď kráľovstvo tvoje, buď vôľa tvoja ako v nebi, tak i na zemi. Chlieb náš každodenný daj nám dnes a odpusť nám naše viny, ako i my odpúšťame svojim vinníkom, a neuveď nás do pokušenia, ale zbav nás zlého."),
];

/// How much of the missal's text a setting has, in percent; None for a part without a fixed text here.
pub fn zhoda_s_misalom(ord: Option<&str>, text: &str) -> Option<i64> {
    let (_, misal) = MISAL.iter().find(|(o, _)| Some(*o) == ord)?;
    let m = kusky(misal);
    let x = kusky(text);
    let pocet = m.iter().filter(|p| x.contains(*p)).count();
    Some((100.0 * pocet as f64 / m.len() as f64 + 0.5).floor() as i64)
}

/// Whether the words have "aleluja", in any spelling.
pub fn ma_aleluja(text: &str) -> bool {
    re!("al+el+u[ij]").test(&pismena(text))
}

// the letters only, lower case, as the comparisons below see them
fn pismena(t: &str) -> String {
    js::nfd(t).to_lowercase().chars().filter(|c| c.is_ascii_lowercase()).collect()
}
// pieces of five letters, so a word broken into syllables in an imported song still counts
fn kusky(t: &str) -> HashSet<String> {
    let l: Vec<char> = pismena(t).chars().collect();
    (0..l.len().saturating_sub(4)).map(|i| l[i..i + 5].iter().collect()).collect()
}
/// The words lower case without diacritics, every run of other characters as one space: the text the guess reads.
fn slova(t: &str) -> String {
    let mut out = String::new();
    for c in js::nfd(t).chars().filter(|c| !matches!(c, '\u{300}'..='\u{36f}')).collect::<String>().to_lowercase().chars() {
        if c.is_ascii_lowercase() {
            out.push(c);
        } else if !out.ends_with(' ') {
            out.push(' ');
        }
    }
    out
}

// the themes and their words, a pattern each (lower case, without diacritics)
const TEMY_SLOVA: &[(&str, &str)] = &[
    ("maria", "mari[ae]|matk|madon|panna|panno|zdravas"),
    ("eucharistia", "chlieb|chleb|hosti|eucharist|oltar|telo a krv|vino|sviatost"),
    ("duch", "duch[ua]? svat|duchu|svaty duch|pridi duch"),
    ("kriz", "kriz|golgot|ran[yach]+ tvoj|trpel|tvoja krv"),
    ("vzkriesenie", "vzkries|vstal|z mrtvych|prazdny hrob|zije nas"),
    ("narodenie", "betlehem|narodil|jaslick|jezisko|dietatk|pastieri"),
    ("milosrdenstvo", "milosrd|zmiluj|odpust"),
    ("pokanie", "hriech|vin[yu] moj|kaj[ae]m|obrat ma"),
    ("dovera", "dover|neboj|spolieh|v tvojich rukach|opor|skal"),
    ("laska", "lask|milujes|milujem"),
    ("vdaka", "dakuj|vdak"),
    ("poslanie", "posli|chod|ohlasuj|svedk|do sveta"),
    ("svetlo", "svetl|ziar|svieti"),
    ("pokoj", "pokoj"),
    ("radost", "radost|raduj|vesel|tancuj"),
    ("stvorenie", "stvoril|stvorit|hviezd|hory|more"),
    ("kral", "kral|panuj|korun"),
    ("pastier", "pastier|ovc"),
    ("nadej", "nadej"),
    ("uzdravenie", "uzdrav|uzdrov"),
    ("slovo", "tvoje slovo|slovo tvoje|slovo bozie"),
    ("obeta", "prinas|obet|dary|odovzdav"),
    ("tuzba", "tuzi|tuzb|smad|hladam"),
    ("chvala", "chval|velebi|spievaj|oslavuj|haleluja|aleluja|hosana"),
];
thread_local! {
    static TEMY_RE: Vec<Re> = TEMY_SLOVA.iter().map(|(_, p)| Re::new(p, "")).collect();
}
// words that stand in songs about anything count less
const BEZNE: &[(&str, f64)] = &[("laska", 0.6), ("chvala", 0.7), ("kral", 0.7), ("radost", 0.7), ("svetlo", 0.7), ("stvorenie", 0.6), ("milosrdenstvo", 0.7)];
const TEMA_KDE: &[(&str, &[&str], &str)] = &[
    ("radost", &["vstup"], "otvorenie"), ("chvala", &["vstup"], "chvala"), ("kral", &["vstup"], "chvala"), ("stvorenie", &["vstup"], "chvala"),
    ("vzkriesenie", &["vstup", "zaver"], "chvala"), ("narodenie", &["vstup"], "poklona"), ("svetlo", &["vstup"], "chvala"), ("duch", &["vstup", "prijimanie"], "duch"),
    ("uzdravenie", &["vstup"], "prosba"), ("pokanie", &["vstup"], "prosba"), ("slovo", &["vstup"], "chvala"), ("obeta", &["obetovanie", "prijimanie"], "odovzdanie"),
    ("eucharistia", &["prijimanie", "obetovanie"], "poklona"), ("laska", &["prijimanie", "vstup"], "chvala"), ("tuzba", &["prijimanie", "vstup"], "odovzdanie"),
    ("kriz", &["prijimanie", "zaver"], "odovzdanie"), ("pastier", &["prijimanie"], "odovzdanie"), ("vdaka", &["podakovanie", "zaver"], "vdaka"),
    ("poslanie", &["zaver"], "poslanie"), ("maria", &["zaver"], "maria"), ("dovera", &["zaver", "prijimanie"], "odovzdanie"),
    ("nadej", &["zaver", "prijimanie"], "chvala"), ("milosrdenstvo", &["zaver", "vstup"], "prosba"), ("pokoj", &["zaver"], "poklona"),
];
// a tag is a person's word, so it counts as much as the main theme
const ZNACKA_KDE: &[(&str, &str)] = &[
    ("úvod", "vstup"),
    ("obetovanie", "obetovanie"),
    ("prijímanie", "prijimanie"),
    ("záver", "zaver"),
    ("vianočná", "vstup"),
    ("ranná", "vstup"),
];

/// The best of these by points: the first, and others almost as good. Ties keep the order they came in.
fn najlepsie(body: &[(&str, f64)], kolko: usize) -> Vec<String> {
    let mut l: Vec<(&str, f64)> = body.iter().copied().filter(|(_, b)| *b > 0.0).collect();
    l.sort_by(|a, b| b.1.total_cmp(&a.1));
    let Some(&(_, top)) = l.first() else { return vec![] };
    l.into_iter().filter(|(_, b)| *b >= top - 1.0).take(kolko).map(|(k, _)| k.to_string()).collect()
}
/// Adds points to a key, keeping the keys in the order they first got points (a JavaScript Map).
fn plus<'a>(m: &mut Vec<(&'a str, f64)>, k: &'a str, b: f64) {
    match m.iter_mut().find(|(x, _)| *x == k) {
        Some(p) => p.1 += b,
        None => m.push((k, b)),
    }
}

/// A song as the database has it: its tags and the beats a minute of its notes.
pub struct NaOdhad<'a> {
    pub title: &'a str,
    pub artist: Option<&'a str>,
    pub lyrics: &'a str,
    pub tags: &'a [String],
    pub tempo: Option<i64>,
}

pub fn odhad(s: &NaOdhad) -> Zaradenie {
    let text = slova(&format!("{} {}", s.title, s.lyrics));
    let dlzka = pismena(s.lyrics).len() as f64;
    let nazov = format!(" {} ", slova(s.title));
    let je = |t: &str| s.tags.iter().any(|x| x == t);
    let detska = je("detská") || je("ukazovačka");
    let worship = je("happyworship") || je("chválová");

    // a setting of the Ordinary has the missal's words and little more
    let mut ord: Option<&str> = None;
    for o in ["gloria", "otcenas", "svaty", "baranok"] {
        let dlzka_misala = MISAL.iter().find(|(k, _)| *k == o).map_or(0, |(_, t)| pismena(t).len());
        if ord.is_none() && zhoda_s_misalom(Some(o), s.lyrics).unwrap_or(0) >= 60 && dlzka < 3.2 * dlzka_misala as f64 {
            ord = Some(o);
        }
    }
    // or its name, when the words are another translation or only the cue
    if ord.is_none() && re!(r"^ (kyrie|pane zmiluj sa) ").test(&nazov) && re!(".").test(&text) && dlzka < 260.0 {
        ord = Some("kyrie");
    }
    if ord.is_none() && re!(r"^ (svaty|sanctus) ").test(&nazov) && re!("hosan").test(&text) && dlzka < 600.0 {
        ord = Some("svaty");
    }
    if ord.is_none() && re!(r"^ (baranok( bozi)?|agnus dei) ").test(&nazov) && re!(r"zmiluj|miserere").test(&text) && dlzka < 400.0 {
        ord = Some("baranok");
    }
    let aleluj = re!(r"al+el+u[ij]a?", "g").all(&pismena(s.lyrics)).count() as f64;
    if ord.is_none() && re!(r"^ al+el+u[ij]a ").test(&nazov) && aleluj * 8.0 >= dlzka * 0.5 {
        ord = Some("aleluja");
    }

    // the themes its words name most
    let mut kolko: Vec<(&str, f64)> = TEMY_RE.with(|res| {
        TEMY_SLOVA
            .iter()
            .zip(res)
            .filter_map(|((t, _), re)| {
                let n = re.all(&text).count() + if re.test(&nazov) { 3 } else { 0 };
                let bezne = BEZNE.iter().find(|(k, _)| k == t).map_or(1.0, |(_, b)| *b);
                let n = n as f64 * bezne;
                (n > 1.0).then_some((*t, n))
            })
            .collect()
    });
    kolko.sort_by(|a, b| b.1.total_cmp(&a.1));
    let temy: Vec<&str> = kolko.iter().take(3).map(|(t, _)| *t).collect();

    let mut obdobia = vec![];
    if je("vianočná") || je("božie dieťa") || re!(r"betlehem.*(jasl|narod|pastier)|jaslick").test(&text) {
        obdobia.push("vianoce");
    } else if je("adventná") || je("adventné") {
        obdobia.push("advent");
    } else if je("veľká noc") || re!(r"vstal z mrtvych|z mrtvych vstal|vzkrieseny je").test(&text) {
        obdobia.push("velka_noc");
    } else if je("pôstna") || je("krížová cesta") {
        obdobia.push("post");
    }
    // a tempo of 0 is no tempo, as in JavaScript
    let zivost = match s.tempo.filter(|t| *t != 0) {
        Some(t) if t < 70 => 2,
        Some(t) if t <= 95 => 3,
        Some(t) if t <= 120 => 4,
        Some(_) => 5,
        None if detska || temy.first() == Some(&"radost") => 4,
        None if je("pokojná") || je("kľudná") => 2,
        None => 3,
    };

    let (mut casti, mut roly): (Vec<(&str, f64)>, Vec<(&str, f64)>) = (vec![], vec![]);
    for (i, t) in temy.iter().enumerate() {
        if let Some((_, kde_casti, rola)) = TEMA_KDE.iter().find(|(k, _, _)| k == t) {
            for (j, c) in kde_casti.iter().enumerate() {
                plus(&mut casti, c, 3.0 - i as f64 - 1.5 * j as f64);
            }
            plus(&mut roly, rola, 3.0 - i as f64);
        }
    }
    for t in s.tags {
        if let Some((_, c)) = ZNACKA_KDE.iter().find(|(k, _)| *k == t.as_str()) {
            plus(&mut casti, c, 3.0);
        }
    }
    if zivost >= 4 {
        plus(&mut casti, "vstup", 1.5);
        plus(&mut casti, "zaver", 1.0);
        plus(&mut roly, "chvala", 1.0);
    } else if zivost <= 2 {
        plus(&mut casti, "prijimanie", 1.0);
        plus(&mut roly, "poklona", 1.0);
    }
    if worship {
        plus(&mut roly, "chvala", 1.0);
    }
    let chvaly = if ord.is_some() || detska { vec![] } else { najlepsie(&roly, 2) };
    let omsa = !detska && (ord.is_some() || !s.tags.is_empty() || !temy.is_empty());
    let adoracia = ord.is_none() && !detska && zivost <= 3 && chvaly.iter().any(|r| matches!(r.as_str(), "poklona" | "odovzdanie" | "prosba"));
    Zaradenie {
        ord: ord.map(String::from),
        casti: if ord.is_some() { vec![] } else { najlepsie(&casti, 2) },
        obdobia: obdobia.into_iter().map(String::from).collect(),
        temy: temy.into_iter().map(String::from).collect(),
        chvaly,
        zivost,
        omsa,
        adoracia,
        liturgicka: ord.is_some() || je("liturgické") || re!("taiz", "i").test(s.artist.unwrap_or("")),
        poznamka: if detska { "detská pieseň".into() } else { String::new() },
    }
}

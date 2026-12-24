//! Port of lib/program/den.ts, the parts the server uses.
use crate::js;

use super::typy::{Den, TYPY, popis};

const DNI: [&str; 7] = ["nedeľa", "pondelok", "utorok", "streda", "štvrtok", "piatok", "sobota"];

/// Text for comparing: without diacritics, lower case, only letters, digits and dots.
pub fn bez(s: &str) -> String {
    let lower: String = js::nfd(s).chars().filter(|c| !matches!(c, '\u{300}'..='\u{36f}')).collect::<String>().to_lowercase();
    let kept: String = lower.chars().map(|c| if c.is_ascii_lowercase() || c.is_ascii_digit() || c == '.' || c == ' ' { c } else { ' ' }).collect();
    js::one_line(&kept)
}
/// "20. 12. 2026" from "2026-12-20"
pub fn datum(d: &str) -> String {
    let p: Vec<String> = d.split('-').map(|x| js::show(js::number(x))).collect();
    format!("{}. {}. {}", p[2], p[1], p[0])
}
pub fn plus_dni(d: &str, n: i64) -> String {
    js::show_day(js::parse_day(d).unwrap_or(0) + n)
}
pub fn den_tyzdna(d: &str) -> &'static str {
    js::parse_day(d).map_or("", |n| DNI[js::weekday(n) as usize])
}
/// One evening Mass has the key of its day with a v behind it.
pub fn kluc_dna(x: &Den) -> String {
    if x.vecer { format!("{}v", x.d) } else { x.d.clone() }
}
/// The name a programme has until someone gives it another: the day for a Mass, the kind and the date for the rest.
pub fn meno_dna(typ: &str, x: &Den) -> String {
    let s = if typ == "omsa" { x.nazov.clone() } else { format!("{}, {}", popis(TYPY, typ), datum(&x.d)) };
    js::slice16(&s, 0, 120).to_string()
}
/// Whether the Mass is said on this day (pravidla(d).omsa).
pub fn ma_omsu(x: &Den) -> bool {
    !matches!(x.id.as_str(), "friday_of_the_passion_of_the_lord" | "holy_saturday" | "holy_saturday_v")
}

//! lib/notes/parts.ts: the part of a tune a player sees first, the instrument from Môj part when it is one of ours.
pub fn default_part(my_instruments: &[String]) -> &'static str {
    my_instruments.iter().find_map(|i| match i.as_str() {
        "Violin" => Some("husle"),
        "Saxophone" => Some("saxofon"),
        "Accordion" => Some("akordeon"),
        _ => None,
    }).unwrap_or("spev")
}

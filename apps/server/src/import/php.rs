//! PHP's trim() family strips only " \t\n\r\0\x0B"; JavaScript's trim() strips every Unicode space. The import keeps
//! PHP's behaviour so a song comes out as it did on the old site.
const CHARS: &[char] = &[' ', '\t', '\n', '\r', '\0', '\x0b'];

pub fn ltrim(s: &str) -> &str {
    s.trim_start_matches(CHARS)
}
pub fn rtrim(s: &str) -> &str {
    s.trim_end_matches(CHARS)
}
pub fn trim(s: &str) -> &str {
    rtrim(ltrim(s))
}
/// Length in UTF-8 bytes, as PHP's strlen() counts.
pub fn strlen(s: &str) -> usize {
    s.len()
}

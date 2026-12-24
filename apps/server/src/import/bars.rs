//! Port of lib/notes/bars.ts: bars of an ABC tune that are not as long as its meter says. The import saves no notes with such
//! a bar. A pickup at the start, the last bar and a bar next to a repeat or a double bar may be shorter; no bar may be longer.
use crate::js;
use crate::re;

/// As in JavaScript, where a number too long for a fraction only loses its last digits.
type Frac = (f64, f64);

fn frac(n: f64, d: f64) -> Frac {
    let (mut a, mut b) = (n, d);
    while b != 0.0 && !b.is_nan() {
        (a, b) = (b, a % b);
    }
    let g = if a == 0.0 || a.is_nan() { 1.0 } else { a.abs() };
    (n / g, d / g)
}
fn add(a: Frac, b: Frac) -> Frac {
    frac(a.0 * b.1 + b.0 * a.1, a.1 * b.1)
}
fn mul(a: Frac, b: Frac) -> Frac {
    frac(a.0 * b.0, a.1 * b.1)
}
fn cmp(a: Frac, b: Frac) -> f64 {
    a.0 * b.1 - b.0 * a.1
}

pub struct BarProblem {
    pub bar: i64,
    pub voice: String,
    pub length: String,
    pub meter: String,
}

#[derive(Clone)]
struct Meter {
    text: String,
    full: Frac,
    den: f64,
}

/// "4/4", "6/8", "2+3/8", "C", "C|"; None for "none" or a free meter.
fn meter_of(field: &str) -> Option<Meter> {
    let t = js::trim(field);
    if t == "C" {
        return Some(Meter { text: "4/4".into(), full: (1.0, 1.0), den: 4.0 });
    }
    if t == "C|" {
        return Some(Meter { text: "2/2".into(), full: (1.0, 1.0), den: 2.0 });
    }
    let m = re!(r"^(\d+(?:\+\d+)*)\s*/\s*(\d+)").find(t)?;
    let den = js::number(m.get(2));
    let num: f64 = m.get(1).split('+').map(js::number).sum();
    (num != 0.0 && den != 0.0).then(|| Meter { text: format!("{}/{}", js::show(num), js::show(den)), full: frac(num, den), den })
}

/// A length as ABC writes it after a note: "" 1, "2", "/" a half, "//" a quarter, "3/2", "/4".
fn length_of(num: &str, slashes: &str, den: &str) -> Frac {
    let n = if num.is_empty() { 1.0 } else { js::number(num) };
    if slashes.is_empty() {
        return (n, 1.0);
    }
    frac(n, if den.is_empty() { 2f64.powi(slashes.len() as i32) } else { js::number(den) })
}

struct Bar {
    voice: String,
    n: i64,
    len: Frac,
    meter: Option<Meter>,
    after_section: bool,
    before_section: bool,
    whole: bool,
}
struct Voice {
    name: String,
    n: i64,
    len: Frac,
    after_section: bool,
    any: bool,
    whole: bool,
}
#[derive(Default)]
struct Reader {
    bars: Vec<Bar>,
    meter: Option<Meter>,
    unit: Option<Frac>,
    in_body: bool,
    voices: Vec<Voice>,
    voice: String,
}
impl Reader {
    fn cur(&mut self) -> &mut Voice {
        let i = self.voices.iter().position(|v| v.name == self.voice).unwrap_or_else(|| {
            self.voices.push(Voice { name: self.voice.clone(), n: 0, len: (0.0, 1.0), after_section: false, any: false, whole: false });
            self.voices.len() - 1
        });
        &mut self.voices[i]
    }
    fn close(&mut self, section: bool) {
        let meter = self.meter.clone();
        let v = self.cur();
        let bar = v.any.then(|| {
            v.n += 1;
            Bar { voice: v.name.clone(), n: v.n, len: v.len, meter, after_section: v.after_section, before_section: section, whole: v.whole }
        });
        *v = Voice { name: std::mem::take(&mut v.name), n: v.n, len: (0.0, 1.0), after_section: section, any: false, whole: false };
        self.bars.extend(bar);
    }
    /// L: missing is 1/16 under a meter shorter than 3/4, else 1/8
    fn unit(&self) -> Frac {
        self.unit.unwrap_or(if self.meter.as_ref().is_some_and(|m| cmp(m.full, (3.0, 4.0)) < 0.0) { (1.0, 16.0) } else { (1.0, 8.0) })
    }
    fn field(&mut self, name: &str, value: &str) {
        match name {
            "M" => self.meter = meter_of(value),
            "L" => {
                if let Some(m) = re!(r"^\s*(\d+)\s*/\s*(\d+)").find(value) {
                    self.unit = Some(frac(js::number(m.get(1)), js::number(m.get(2))));
                }
            }
            "V" if self.in_body => self.voice = js::trim(value).split(js::is_space).next().unwrap_or("").to_string(),
            _ => {}
        }
    }
}

/// Every bar of the tune with its length, per voice, in the order written.
fn bars_of(abc: &str) -> Vec<Bar> {
    let mut r = Reader::default();
    for raw in abc.replace("\r\n", "\n").replace('\r', "\n").split('\n') {
        if let Some(head) = re!(r"^([A-Za-z]):(.*)$").find(raw) {
            r.field(head.get(1), head.get(2));
            r.in_body |= head.get(1) == "K";
            continue;
        }
        if !r.in_body {
            continue;
        }
        // comments, chord names and text in quotes, decorations and grace notes take no time
        let line = re!(r"(?<!\\)%.*$").replace(raw, |_| String::new());
        let line = re!(r#""[^"]*""#).sub(&line, " ");
        let line = re!(r"![^!\n]*!|\+[^+\n]*\+").sub(&line, " ");
        let line = re!(r"\{[^}]*\}").sub(&line, " ");
        let mut line = &*line;
        // how many notes of a tuplet are left, and its factor
        let mut tuplet: Option<(f64, Frac)> = None;
        while let Some(c) = line.chars().next() {
            if let Some(m) = re!(r"^\[([A-Za-z]):([^\]]*)\]").find(line) {
                if m.get(1) == "V" {
                    r.close(false);
                }
                r.field(m.get(1), m.get(2));
                line = &line[m.end()..];
            } else if let Some(m) = re!(r"^(?:\[\||\|\]|:*\|+:*|::)").find(line) {
                r.close(m.get(0) != "|");
                line = &line[m.end()..];
                line = &line[re!(r"^\d+(?:[,-]\d+)*").find(line).map_or(0, |n| n.end())..];
            } else if let Some(m) = re!(r"^\[\d+(?:[,-]\d+)*").find(line) {
                // an ending "[1" after a bar line
                line = &line[m.end()..];
            } else if let Some(m) = re!(r"^\((\d)(?::(\d*))?(?::(\d*))?").find(line) {
                let p = js::number(m.get(1));
                let compound = r.meter.as_ref().is_some_and(|m| m.den == 8.0 && m.full.0 * 8.0 / m.full.1 % 3.0 == 0.0);
                let q = match (m.get(2), m.get(1)) {
                    ("", "2" | "4" | "8") => 3.0,
                    ("", "3" | "6") => 2.0,
                    ("", _) => if compound { 3.0 } else { 2.0 },
                    (q, _) => js::number(q),
                };
                tuplet = Some((if m.get(3).is_empty() { p } else { js::number(m.get(3)) }, frac(q, p)));
                line = &line[m.end()..];
            } else if let Some(m) = re!(r"^Z(\d*)").find(line) {
                // a rest of whole bars is as long as the meter, whatever it is
                let v = r.cur();
                v.any = true;
                v.whole = true;
                line = &line[m.end()..];
            } else {
                let chord = re!(r"^\[((?:[\^_=]*[A-Ga-g][,']*[\d/]*\s*-?)+)\](\d*)(/*)(\d*)").find(line);
                let is_chord = chord.is_some();
                let Some(m) = chord.or_else(|| re!(r"^(?:\^\^|\^|__|_|=)?([A-Ga-gzx])[,']*(\d*)(/*)(\d*)").find(line)) else {
                    line = &line[c.len_utf8()..];
                    continue;
                };
                let mut len = mul(length_of(m.get(2), m.get(3), m.get(4)), r.unit());
                // the length written after the first note of a chord: "[C2E2G2]" is a half note
                if let Some(first) = is_chord.then(|| re!(r"^[\^_=]*[A-Ga-g][,']*(\d*)(/*)(\d*)").find(js::trim(m.get(1)))).flatten() {
                    len = mul(len, length_of(first.get(1), first.get(2), first.get(3)));
                }
                if let Some((left, factor)) = &mut tuplet {
                    len = mul(len, *factor);
                    *left -= 1.0;
                    if *left <= 0.0 {
                        tuplet = None;
                    }
                }
                let v = r.cur();
                v.len = add(v.len, len);
                v.any = true;
                line = &line[m.end()..];
            }
        }
    }
    for i in 0..r.voices.len() {
        r.voice = r.voices[i].name.clone();
        r.close(false);
    }
    r.bars
}

fn length_text(len: Frac, den: f64) -> String {
    let n = len.0 * den / len.1;
    let (a, b) = if js::whole(n).is_some() { (n, den) } else { len };
    format!("{}/{}", js::show(a), js::show(b))
}

/// The bars whose length does not fit the meter, each with what it has and what it should have.
pub fn bar_problems(abc: &str) -> Vec<BarProblem> {
    let bars = bars_of(abc);
    let mut voices: Vec<String> = vec![];
    for b in &bars {
        if !voices.contains(&b.voice) {
            voices.push(b.voice.clone());
        }
    }
    let mut out = vec![];
    for name in &voices {
        let mine: Vec<&Bar> = bars.iter().filter(|b| &b.voice == name).collect();
        for (i, b) in mine.iter().enumerate() {
            let Some(meter) = &b.meter else { continue };
            let c = cmp(b.len, meter.full);
            if b.whole || c == 0.0 {
                continue;
            }
            if c < 0.0 && (i == 0 || i == mine.len() - 1 || b.after_section || b.before_section) {
                continue;
            }
            out.push(BarProblem {
                bar: b.n,
                voice: if voices.len() > 1 { name.clone() } else { String::new() },
                length: length_text(b.len, meter.den),
                meter: meter.text.clone(),
            });
        }
    }
    out
}

/// The problems in one sentence: the first three bars, then how many more.
pub fn bars_summary(problems: &[BarProblem]) -> String {
    let one = |p: &BarProblem| format!("takt {}{} má {} namiesto {}", p.bar, if p.voice.is_empty() { String::new() } else { format!(" (hlas {})", p.voice) }, p.length, p.meter);
    let more = problems.len() as i64 - 3;
    let head: Vec<String> = problems.iter().take(3).map(one).collect();
    head.join(", ") + &if more > 0 { format!(" a ďalších {more}") } else { String::new() }
}

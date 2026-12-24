//! Port of lib/premietanie.ts: what a screen (plátno) shows, as the server keeps it and sends it to the pages.
use serde::{Deserialize, Serialize, Serializer};
use serde_json::Value;

use crate::js;
use crate::shared::slides::Step;

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Pos {
    pub song: i64,
    pub step: i64,
}

/// `tma` darkens the background under the words (0 to 80 percent), `pismo` scales the words (60 to 100 percent).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Look {
    pub bg: String,
    pub url: String,
    pub tma: i64,
    pub pismo: i64,
}
impl Default for Look {
    fn default() -> Look {
        Look { bg: "cierna".into(), url: String::new(), tma: 35, pismo: 100 }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Zariadenie {
    pub id: String,
    pub meno: String,
    /// when it became the projector, in ms
    #[serde(default, skip_serializing_if = "Option::is_none", serialize_with = "num_opt")]
    pub kedy: Option<f64>,
}
/// A whole number is written as one, as JavaScript writes it.
fn num_opt<S: Serializer>(v: &Option<f64>, s: S) -> Result<S::Ok, S::Error> {
    js::num(v.unwrap_or(0.0)).serialize(s)
}

#[derive(Clone, Debug, Serialize)]
pub struct MiestoRef {
    pub id: i64,
    pub meno: String,
}

/// What the pages of a screen get: everything but the words of its songs.
#[derive(Clone, Serialize)]
pub struct Stav {
    pub name: String,
    pub miesto: Option<MiestoRef>,
    pub zariadenie: Option<Zariadenie>,
    pub kniha: Option<i64>,
    pub claimed: bool,
    pub rev: i64,
    pub prog: i64,
    pub from: Option<String>,
    pub queue: Vec<i64>,
    pub pos: Pos,
    pub blank: bool,
    pub look: Look,
    pub outputs: usize,
    /// set only on the message that sends the controllers to another screen
    #[serde(skip_serializing_if = "Option::is_none")]
    pub presun: Option<String>,
}

/// Which song a place in the program is, so that it is found again when the order changes: its id and which of
/// the times it is in the queue it is.
#[derive(Clone, Copy, Debug)]
pub struct Kopia {
    pub id: i64,
    pub n: i64,
    pub z: i64,
}

/// The queue's item at an index, undefined (None) outside it and for a negative index.
pub fn at(queue: &[i64], i: i64) -> Option<i64> {
    usize::try_from(i).ok().and_then(|i| queue.get(i)).copied()
}
/// Every place the id has in the queue.
fn miesta(queue: &[i64], id: i64) -> Vec<i64> {
    queue.iter().enumerate().filter(|(_, x)| **x == id).map(|(i, _)| i as i64).collect()
}
pub fn kopia(queue: &[i64], song: i64) -> Option<Kopia> {
    let id = at(queue, song)?;
    let kde = miesta(queue, id);
    Some(Kopia { id, n: kde.iter().position(|&i| i == song).map_or(-1, |p| p as i64), z: kde.len() as i64 })
}
/// Where it is in the order now; when there are more or fewer of them than before, the nearest one; -1 when it is gone.
pub fn kde(queue: &[i64], k: Option<Kopia>, song: i64) -> i64 {
    let tam = k.map_or(vec![], |k| miesta(queue, k.id));
    if let Some(k) = k {
        if tam.len() as i64 == k.z {
            if let Some(i) = at_index(&tam, k.n) {
                return i;
            }
        }
    }
    let mut best = -1;
    for &i in &tam {
        if best < 0 || (i - song).abs() < (best - song).abs() {
            best = i;
        }
    }
    best
}
fn at_index(list: &[i64], i: i64) -> Option<i64> {
    usize::try_from(i).ok().and_then(|i| list.get(i)).copied()
}

/// A song of a program: a song of the database, a hymn of the JKS or a prayer (`unsung`), which have no page to fix.
pub struct ProgSong {
    pub id: i64,
    pub title: String,
    pub artist: Option<String>,
    pub steps: Vec<Step>,
    pub drafted: bool,
    pub problems: Vec<String>,
    pub unsung: bool,
}
impl Serialize for ProgSong {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        let (id, title, artist) = (js::value(self.id), js::value(&self.title), js::value(&self.artist));
        let (steps, drafted, problems) = (js::value(&self.steps), js::value(self.drafted), js::value(&self.problems));
        let v: Value = if self.unsung {
            js::object([("id", id), ("drafted", drafted), ("problems", problems), ("title", title), ("artist", artist), ("steps", steps)])
        } else {
            js::object([("id", id), ("title", title), ("artist", artist), ("steps", steps), ("drafted", drafted), ("problems", problems)])
        };
        v.serialize(s)
    }
}

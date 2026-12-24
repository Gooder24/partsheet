//! JSON files next to the database: the weekly sync rebuilds the database but never touches them. A write replaces the
//! whole file at once, so a reader never sees half of it.
use std::any::Any;
use std::cell::RefCell;
use std::collections::HashMap;
use std::fs;
use std::io::{self, Read, Write};
use std::os::unix::fs::MetadataExt;
use std::path::Path;
use std::rc::Rc;

use serde_json::Value;

use crate::{db, js};

pub struct Subor {
    pub name: &'static str,
    /// what a missing file means: "{}" or "[]"
    pub empty: &'static str,
}

type Kept = HashMap<&'static str, (String, Rc<dyn Any>)>;
thread_local!(static KEPT: RefCell<Kept> = RefCell::default());

/// Ends the request with what an exception of node:fs says; the import and the list show it to the person.
fn failed(e: io::Error, what: &str) -> ! {
    let why = match e.raw_os_error() {
        Some(1) => "EPERM: operation not permitted",
        Some(2) => "ENOENT: no such file or directory",
        Some(5) => "EIO: i/o error",
        Some(13) => "EACCES: permission denied",
        Some(21) => "EISDIR: illegal operation on a directory",
        Some(24) => "EMFILE: too many open files",
        Some(28) => "ENOSPC: no space left on device",
        Some(30) => "EROFS: read-only file system",
        _ => panic!("{e}, {what}"),
    };
    panic!("{why}, {what}")
}

/// What tells one state of a file from another; "" when it is not there.
pub fn stamp(file: &Path) -> String {
    fs::metadata(file).map_or_else(|_| String::new(), |m| format!("{} {}.{} {}", m.ino(), m.mtime(), m.mtime_nsec(), m.size()))
}

impl Subor {
    /// A copy of its own, to change and write; keys in JavaScript's order.
    pub fn read(&self) -> Value {
        let file = db::beside(self.name);
        if !file.exists() {
            return js::parse(self.empty).expect("json");
        }
        let mut text = vec![];
        let mut open = fs::File::open(&file).unwrap_or_else(|e| failed(e, &format!("open '{}'", file.display())));
        open.read_to_end(&mut text).unwrap_or_else(|e| failed(e, "read"));
        let text = String::from_utf8_lossy(&text);
        js::parse(&text).unwrap_or_else(|| panic!("{}", js::json_error(&text)))
    }
    /// For reading only: what `make` got out of the file, not made again until the file changes. One `make` a file.
    pub fn look<T: 'static>(&self, make: impl FnOnce(Value) -> T) -> Rc<T> {
        let now = stamp(&db::beside(self.name));
        if let Some(hit) = KEPT.with_borrow(|k| k.get(self.name).filter(|(s, _)| *s == now).map(|(_, d)| d.clone())) {
            return hit.downcast().expect("one shape a file");
        }
        let made = Rc::new(make(self.read()));
        KEPT.with_borrow_mut(|k| k.insert(self.name, (now, made.clone())));
        made
    }
    pub fn write(&self, data: &Value) {
        let mut data = data.clone();
        js::settle(&mut data);
        let file = db::beside(self.name);
        let tmp = file.with_file_name(format!("{}.{}.tmp", self.name, std::process::id()));
        let mut open = fs::File::create(&tmp).unwrap_or_else(|e| failed(e, &format!("open '{}'", tmp.display())));
        open.write_all((serde_json::to_string_pretty(&data).expect("json") + "\n").as_bytes()).unwrap_or_else(|e| failed(e, "write"));
        fs::rename(&tmp, &file).unwrap_or_else(|e| failed(e, &format!("rename '{}' -> '{}'", tmp.display(), file.display())));
    }
}

/// Local time as the old site and the sync write it: "2026-12-24 10:05:00".
pub fn now() -> String {
    js::local(js::now_ms())
}
/// Today in Slovakia: "2026-12-24".
pub fn dnes() -> String {
    now()[..10].to_string()
}

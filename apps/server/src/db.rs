//! The database: the app reads through one connection; a save opens its own (`write`). A query that fails panics, which
//! answers that one request with 500, as an exception did in the node server.
use std::cell::OnceCell;
use std::path::PathBuf;
use std::sync::OnceLock;

pub use rusqlite::{Connection, Row};
use rusqlite::{OpenFlags, Params};

static FILE: OnceLock<PathBuf> = OnceLock::new();
thread_local!(static DB: OnceCell<Connection> = const { OnceCell::new() });

/// PARTSHEET_DB, else data/partsheet.sqlite of the repository.
pub fn file() -> &'static PathBuf {
    FILE.get_or_init(|| std::env::var_os("PARTSHEET_DB").map_or_else(|| PathBuf::from("../../data/partsheet.sqlite"), PathBuf::from))
}
/// A file next to the database.
pub fn beside(name: &str) -> PathBuf {
    file().with_file_name(name)
}
pub fn with<T>(f: impl FnOnce(&Connection) -> T) -> T {
    DB.with(|c| f(c.get_or_init(|| {
        let db = Connection::open_with_flags(file(), OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX).unwrap_or_else(|e| panic!("{}: {e}", file().display()));
        db.set_prepared_statement_cache_capacity(64);
        db
    })))
}
/// Ends the request as an exception of node:sqlite did: the log gets the query, whoever catches it only the reason.
pub fn failed(e: rusqlite::Error, sql: &str) -> ! {
    eprintln!("{e}: {sql}");
    panic!("{e}")
}
/// Every row: `all("SELECT id FROM songs WHERE owner_id = ?", [id], |r| r.get(0))`.
pub fn all<T>(sql: &str, args: impl Params, row: impl FnMut(&Row) -> rusqlite::Result<T>) -> Vec<T> {
    with(|db| {
        let mut s = db.prepare_cached(sql).unwrap_or_else(|e| failed(e, sql));
        s.query_map(args, row).and_then(Iterator::collect).unwrap_or_else(|e| failed(e, sql))
    })
}
/// The first row, None without one.
pub fn one<T>(sql: &str, args: impl Params, row: impl FnOnce(&Row) -> rusqlite::Result<T>) -> Option<T> {
    with(|db| {
        let mut s = db.prepare_cached(sql).unwrap_or_else(|e| failed(e, sql));
        let mut rows = s.query(args).unwrap_or_else(|e| failed(e, sql));
        rows.next().and_then(|r| r.map(row).transpose()).unwrap_or_else(|e| failed(e, sql))
    })
}
/// Runs `f` in a transaction of its own connection (BEGIN IMMEDIATE); a panic inside rolls it back.
pub fn write<T>(f: impl FnOnce(&Connection) -> T) -> T {
    let mut db = Connection::open(file()).unwrap_or_else(|e| panic!("{e}"));
    // node:sqlite waits for nobody
    db.busy_timeout(std::time::Duration::ZERO).ok();
    let t = db.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate).unwrap_or_else(|e| panic!("{e}"));
    let out = f(&t);
    t.commit().unwrap_or_else(|e| panic!("{e}"));
    out
}
/// "1,2,3" for `IN (…)`; numbers need no quoting.
pub fn list(ids: &[i64]) -> String {
    ids.iter().map(i64::to_string).collect::<Vec<_>>().join(",")
}

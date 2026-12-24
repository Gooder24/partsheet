//! Partsheet's server in Rust: the same addresses, data and files as apps/web/serve.js. One thread holds everything the
//! server knows, as in Node, so nothing needs a lock; only compression and waiting for other servers go aside.
mod auth;
mod data;
mod db;
mod edit;
mod ev;
mod http;
mod import;
mod js;
mod kit;
mod kontrola;
mod manager;
mod modes;
mod premietanie;
mod program;
mod program_store;
mod routes;
mod shared;
mod song_notes;
mod song_sources;
mod songbook_edit;
mod songbook_keys;
mod songs;
mod spevnik;
mod spolocenstva;
mod stlac;
mod subor;
mod zaradenie;
mod zoznam;
mod zoznam_db;

/// Ends this request with 500 and says why in the log.
#[macro_export]
macro_rules! stop {
    ($e:expr) => {
        panic!("{}", $e)
    };
}

fn main() {
    let rt = tokio::runtime::Builder::new_current_thread().enable_all().max_blocking_threads(32).thread_keep_alive(std::time::Duration::from_secs(5)).build().expect("runtime");
    tokio::task::LocalSet::new().block_on(&rt, http::serve());
}

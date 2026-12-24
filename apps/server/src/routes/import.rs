//! /import: songs from a text, a file, photos and links, each saved „na kontrolu“ (`crate::import`).
use std::panic::AssertUnwindSafe;

use bytes::Bytes;
use futures_util::{FutureExt, stream};
use serde_json::json;
use tokio::sync::mpsc;

use crate::edit::choices;
use crate::ev::{End, Endpoint, Entry, File, Form, Page, Resp, error, later, redirect, soon};
use crate::import::photo::MAX_PHOTOS;
use crate::import::run::{Event, Input, Options, message, run_import};
use crate::js;
use crate::shared::zoznam::yt_id;
use crate::zoznam::{na_pridanie, vyber_zisky, zarad_piesen};

pub const PAGES: &[&Page] = &[&IMPORT];
pub const ENDPOINTS: &[&Endpoint] = &[&BEH];

/// Anyone signed in may import; each song becomes theirs, waiting „na kontrolu“.
/// ?url=<YouTube link>&zoznam=<key>: opened from a row of /zoznam, with its recording filled in
const IMPORT: Page = Page {
    id: "/[mode=song]/import",
    title: |_| "Importovať piesne, Partsheet".into(),
    load: Some(|ev| {
        let Some(user) = &ev.user else {
            return redirect(303, format!("/prihlasenie?spat={}", js::encode_uri_component(&format!("{}{}", ev.pathname(), ev.search()))));
        };
        Ok(json!({
            "odkaz": yt_id(ev.q("url").as_deref()).map(|id| format!("https://www.youtube.com/watch?v={id}")),
            "zoznam": na_pridanie(user, ev.q("zoznam").as_deref()),
            "categories": choices().categories,
            "defaultCategory": std::env::var("SPEVNIK_CATEGORY").unwrap_or_else(|_| "Duchovné".into()),
        }))
    }),
    actions: &[],
};

fn input_of(form: &Form) -> Result<Input, String> {
    match form.get("mode") {
        Some("text") => match form.get("text").filter(|t| !js::trim(t).is_empty()) {
            Some(text) => Ok(Input::Text(text.into())),
            None => Err("Vlož text piesní.".into()),
        },
        Some("file") => match form.entry("file") {
            Some(Entry::File(f)) if !f.data.is_empty() => Ok(Input::File(f.clone())),
            _ => Err("Vyber súbor.".into()),
        },
        Some("photo") => {
            let files: Vec<File> = form.files("photos").filter(|f| !f.data.is_empty()).cloned().collect();
            if files.is_empty() {
                return Err("Vyber aspoň jednu fotku.".into());
            }
            if files.len() > MAX_PHOTOS {
                return Err(format!("Naraz sa dá prečítať najviac {MAX_PHOTOS} fotiek, vybraných je {}.", files.len()));
            }
            Ok(Input::Photo(files, form.text("artist").into()))
        }
        Some("link") => {
            let urls: Vec<String> = form.text("urls").split(js::is_space).filter(|u| !u.is_empty()).map(str::to_string).collect();
            if urls.is_empty() { Err("Vlož aspoň jeden odkaz.".into()) } else { Ok(Input::Link(urls)) }
        }
        _ => Err("Neznámy spôsob importu.".into()),
    }
}

/// The answer is a stream of events, one `data: {json}` each. The run goes on to the end even when the page that
/// started it closes, so no song is left half-saved.
const BEH: Endpoint = Endpoint {
    id: "/[mode=song]/import/beh",
    get: None,
    post: Some(End::Later(|ev| soon(async move {
        let Some(user) = ev.user.clone() else { return error(401, "Najprv sa prihlás.") };
        let form = ev.form()?;
        let input = input_of(form);
        let of = |name| js::trim(form.text(name)).to_string();
        let opt = Options { private: form.get("private") == Some("on"), youtube: form.get("youtube") == Some("on"), category: of("category"), source: of("source") };
        let mut row = form.text("zoznam").to_string();

        let (tx, rx) = mpsc::unbounded_channel();
        let send = move |e: &Event| _ = tx.send(Bytes::from(format!("data: {}\n\n", js::stringify(e))));
        later(async move {
            let ended = match input {
                Err(why) => Err(why),
                Ok(input) => {
                    let mut tell = |e: Event| {
                        // opened from a row of /zoznam: the first song that comes out of it is that row's song
                        if let Event::Saved { id, .. } | Event::Updated { id, .. } | Event::Duplicate { id, .. } | Event::Source { id, .. } = &e
                            && !row.is_empty()
                        {
                            zarad_piesen(&user, &row, *id, matches!(e, Event::Saved { .. }));
                            row.clear();
                        }
                        if matches!(e, Event::Complete { .. }) {
                            for z in vyber_zisky(&user.username) {
                                send(&Event::Info { label: format!("+{} XP · {}", z.body, z.popis) });
                            }
                        }
                        send(&e);
                    };
                    let run = AssertUnwindSafe(run_import(&user, input, &opt, &mut tell)).catch_unwind().await;
                    run.unwrap_or_else(|p| Err(message(p))).map_err(|e| format!("Import spadol: {e}"))
                }
            };
            if let Err(error) = ended {
                send(&Event::Error { error });
                send(&Event::Complete { saved: 0 });
            }
        });
        let events = stream::unfold(rx, |mut rx| async move { rx.recv().await.map(|e: Bytes| (e, rx)) });
        Ok(Resp::events("text/event-stream; charset=utf-8", events).with("cache-control", "no-store"))
    }))),
};

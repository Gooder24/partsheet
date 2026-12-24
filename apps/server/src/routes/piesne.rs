//! The song's pages: /[mode]/song/[id] with its editor, its check against the recording and its notes, /[mode]/nova (a
//! new song), and /kontrola, which opens the first song waiting for a check.
use serde_json::json;

use crate::auth::{User, can_edit};
use crate::edit::{choices, clean_edit, delete_song, own_song, owner_of, save_song};
use crate::ev::{Act, Action, Done, Endpoint, Ev, Form, Load, Page, Stop, error, fail, redirect};
use crate::js;
use crate::kontrola::{checked, next_after, queue, waiting};
use crate::manager::songbook;
use crate::shared::key::{key_of, normal_steps};
use crate::shared::parts::default_part;
use crate::shared::program::typy::kam_sa_hodi;
use crate::shared::search::Filter;
use crate::shared::song_list::{ListedSong, SongList, book_list, neighbours};
use crate::shared::zoznam::yt_id;
use crate::song_notes::{clean_abc, my_instruments, notes_of, save_notes};
use crate::song_sources::sources_of;
use crate::songbook_keys::save_songbook_key;
use crate::songs::{self, Song, any_private, library_order};
use crate::spolocenstva::upravi_spevnik;
use crate::zaradenie::zaradenie_piesne;
use crate::zoznam::{na_pridanie, zarad_piesen};

pub const PAGES: &[&Page] = &[&SONG, &UPRAVIT, &KONTROLA_PIESNE, &NOTY, &NOVA, &KONTROLA];
pub const ENDPOINTS: &[&Endpoint] = &[];

const NOT_FOUND: &str = "Takú pieseň nemáme.";
const NOT_IN_BOOK: &str = "Táto pieseň v tom spevníku nie je.";
const NOT_OURS: &str = "Pieseň zo spevnik.mustangy.sk sa tu vymazať nedá.";
const DENIED_EDIT: &str = "Túto pieseň upraví len ten, kto ju pridal, alebo správca.";
const DENIED_CHECK: &str = "Túto pieseň skontroluje len ten, kto ju pridal, alebo správca.";
const DENIED_NOTY: &str = "Noty k tejto piesni upraví len ten, kto ju pridal, alebo správca.";

const SONG: Page = Page {
    id: "/[mode=song]/song/[id=id]",
    title: |d| format!("{}, Partsheet", d["song"]["title"].as_str().unwrap_or_default()),
    load: Some(song_load),
    actions: &[("tonina", Act::Now(tonina))],
};
const UPRAVIT: Page = Page {
    id: "/[mode=song]/song/[id=id]/upravit",
    title: |d| format!("Upraviť {}, Partsheet", d["song"]["title"].as_str().unwrap_or_default()),
    load: Some(upravit_load),
    actions: &[("default", Act::Now(upravit_save))],
};
const KONTROLA_PIESNE: Page = Page {
    id: "/[mode=song]/song/[id=id]/kontrola",
    title: |d| format!("Kontrola: {}, Partsheet", d["song"]["title"].as_str().unwrap_or_default()),
    load: Some(kontrola_load),
    actions: &[("default", Act::Now(kontrola_save))],
};
const NOTY: Page = Page {
    id: "/[mode=song]/song/[id=id]/noty",
    title: |d| format!("Noty {}, Partsheet", d["title"].as_str().unwrap_or_default()),
    load: Some(noty_load),
    actions: &[("ulozit", Act::Now(noty_save)), ("zmazat", Act::Now(noty_clear))],
};
const NOVA: Page = Page {
    id: "/[mode=song]/nova",
    title: |_| "Nová pieseň, Partsheet".into(),
    load: Some(nova_load),
    actions: &[("default", Act::Now(nova_save))],
};
// the link to hand out: opens the first song waiting for a check against its recording, or says nothing is left
const KONTROLA: Page = Page {
    id: "/kontrola",
    title: |_| "Kontrola s videom, Partsheet".into(),
    load: Some(kontrola_front),
    actions: &[],
};

/// The song at the address, or 404.
fn song_at(ev: &Ev) -> Result<Song, Stop> {
    match songs::song(ev.id(), ev.user.as_ref()) {
        Some(s) => Ok(s),
        None => error(404, NOT_FOUND),
    }
}

/// Off to sign in and back to this address, query and all.
fn sign_in_back(ev: &Ev) -> Stop {
    Stop::Redirect(303, format!("/prihlasenie?spat={}", js::encode_uri_component(&format!("{}{}", ev.pathname(), ev.search()))))
}

/// The signed-in user who may edit the song; off to sign in without one, 403 with `denied` for someone else's.
fn editor<'a>(ev: &'a Ev, id: i64, denied: &str) -> Result<&'a User, Stop> {
    let user = ev.signed()?;
    if !can_edit(Some(user), owner_of(id)) {
        return error(403, denied);
    }
    Ok(user)
}

/// Noty are edited by whoever may edit the song: the one who added it, or an admin.
fn noty_editor(ev: &Ev, id: i64) -> Result<&User, Stop> {
    let user = ev.user.as_ref().ok_or_else(|| sign_in_back(ev))?;
    if !can_edit(Some(user), owner_of(id)) {
        return error(403, DENIED_NOTY);
    }
    Ok(user)
}

/// The song as its editor shows it.
fn form_of(s: &Song) -> serde_json::Value {
    let visibility = if !s.item.public {
        "private"
    } else if s.item.needs_review {
        "review"
    } else {
        "public"
    };
    json!({
        "title": s.item.title,
        "artist": s.item.artist,
        "content": s.content,
        "visibility": visibility,
        "difficulty": s.item.difficulty,
        "instruments": s.item.instruments,
        "tags": s.item.tags.iter().map(|t| t.name.as_str()).collect::<Vec<_>>(),
        "youtube": s.youtube,
        "nsfw": s.item.nsfw,
        "capo": s.capo,
    })
}

/// The whole library in its order, as a list.
fn library_list(user: Option<&User>) -> SongList {
    let songs = library_order(user, "", &Filter::default()).into_iter().map(|s| ListedSong { id: s.id, title: s.title, artist: s.artist, key: None }).collect();
    SongList { q: String::new(), search: None, title: None, back: None, book: None, songs }
}

/// The song's page: the song, the list it was opened from (its songbook, or the library) and its notes and sources.
fn song_load(ev: &Ev) -> Load {
    let user = ev.user.as_ref();
    let s = song_at(ev)?;
    let id = s.item.id;
    let editable = can_edit(user, owner_of(id));
    // whoever checks a song against its recording gets the check right away; ?text shows the song's page itself
    if editable && waiting(&s.item) && yt_id(s.youtube.as_deref()).is_some() && ev.q("text").is_none() {
        return redirect(303, format!("/{}/song/{id}/kontrola", ev.mode()));
    }
    // a private song is not kept in the phone, so it does not outlast a sign-out there
    if !s.item.public {
        ev.set_header("x-partsheet-private", "1");
    }
    // ?spevnik=<id>: opened from a songbook, so it walks the songbook, even when tapped before that page had its script
    let spevnik = ev.q("spevnik").map(|x| js::number(&x)).filter(|n| *n != 0.0 && !n.is_nan());
    let book = spevnik.and_then(js::whole).and_then(|b| songbook(b, user));
    let list = book.as_ref().map(|b| {
        let songs = b
            .chapters
            .iter()
            .flat_map(|c| c.songs.iter().map(|x| ListedSong { id: x.item.id, title: x.item.title.clone(), artist: x.item.artist.clone(), key: Some(x.key.clone()) }))
            .collect();
        book_list(b.id, &b.name, upravi_spevnik(user, b.owner_id, b.id), songs)
    });
    // a song opened without a list (a link, the app's history) walks the whole library
    let walked = list.clone().filter(|l| neighbours(Some(l), id).is_some());
    let whole = library_list(user);
    let around = list.as_ref().and_then(|l| neighbours(Some(l), id)).or_else(|| neighbours(Some(&whole), id));
    // a public song that names a private one (the songbook it walks, the song before or after it) is not kept either
    if s.item.public {
        let mut ids: Vec<i64> = walked.iter().flat_map(|l| l.songs.iter().map(|x| x.id)).collect();
        ids.extend(around.iter().flat_map(|a| a.prev.iter().chain(a.next.iter()).map(|x| x.id)));
        if any_private(&ids) {
            ev.set_header("x-partsheet-private", "1");
        }
    }
    let hodi_sa = zaradenie_piesne(id, user).map(|(p, _)| json!({ "na": kam_sa_hodi(&p.kam), "potvrdene": p.potvrdene }));
    Ok(json!({
        "song": s,
        "sources": sources_of(id),
        "hodiSa": hodi_sa,
        "notes": notes_of(id),
        "myPart": default_part(&my_instruments(user.map(|u| u.id))),
        "editable": editable,
        "signedIn": user.is_some(),
        "list": walked,
        "around": around,
    }))
}

/// The owner of the songbook (or an admin) keeps the key the song is now shown in as the key it is played in there.
fn tonina(ev: &Ev, form: &Form) -> Action {
    let user = ev.user.as_ref();
    let song = songs::song(ev.id(), user);
    let book = js::whole(js::number(form.text("spevnik"))).and_then(|b| songbook(b, user));
    let (Some(s), Some(book)) = (song, book) else { return fail(404, json!({ "error": NOT_IN_BOOK })) };
    if !book.chapters.iter().any(|c| c.songs.iter().any(|x| x.item.id == s.item.id)) {
        return fail(404, json!({ "error": NOT_IN_BOOK }));
    }
    if !upravi_spevnik(user, book.owner_id, book.id) {
        return fail(403, json!({ "error": "Tóniny ukladá ten, kto spevník spravuje." }));
    }
    let Some(steps) = js::whole(js::number(form.text("steps"))) else { return fail(400, json!({ "error": "Neplatná tónina." })) };
    let Some(key) = key_of(&s.content, normal_steps(steps)) else {
        return fail(400, json!({ "error": "Pieseň nemá akordy, nie je čo uložiť." }));
    };
    save_songbook_key(book.id, s.item.id, Some(&key));
    Ok(Done::Ok(Some(json!({ "key": key }))))
}

fn upravit_load(ev: &Ev) -> Load {
    let s = song_at(ev)?;
    // not kept in the phone, as the song page is not
    if !s.item.public {
        ev.set_header("x-partsheet-private", "1");
    }
    editor(ev, s.item.id, DENIED_EDIT)?;
    Ok(json!({
        "id": s.item.id,
        "category": s.item.category,
        "choices": choices(),
        "sources": sources_of(s.item.id),
        "deletable": own_song(s.item.id),
        "song": form_of(&s),
    }))
}

fn upravit_save(ev: &Ev, form: &Form) -> Action {
    let id = ev.id();
    if songs::song(id, ev.user.as_ref()).is_none() {
        return error(404, NOT_FOUND);
    }
    let user = editor(ev, id, DENIED_EDIT)?;
    if form.get("vymazat") == Some("on") {
        if !own_song(id) {
            return fail(400, json!({ "error": NOT_OURS }));
        }
        delete_song(user, id);
        return redirect(303, format!("/{}", ev.mode()));
    }
    let edit = match clean_edit(form) {
        Ok(edit) => edit,
        Err(e) => return fail(400, json!({ "error": e })),
    };
    save_song(user, &edit, Some(id));
    redirect(303, format!("/{}/song/{id}", ev.mode()))
}

fn kontrola_load(ev: &Ev) -> Load {
    let s = song_at(ev)?;
    let id = s.item.id;
    // not kept in the phone, as the song page is not
    if !s.item.public {
        ev.set_header("x-partsheet-private", "1");
    }
    let user = editor(ev, id, DENIED_CHECK)?;
    let order = queue(user);
    Ok(json!({
        "id": id,
        "category": s.item.category,
        "choices": choices(),
        "sources": sources_of(id),
        "deletable": own_song(id),
        "video": yt_id(s.youtube.as_deref()),
        "youtube": s.youtube,
        "waiting": waiting(&s.item),
        "at": order.iter().position(|x| *x == id).map_or(0, |i| i + 1),
        "of": order.len(),
        "song": form_of(&s),
    }))
}

/// „Uložiť“ stays on the song; „Overené – ďalšia“ (overene) drops the tag and goes on to the next song in the queue;
/// „Vymazať pieseň“ (vymazat) deletes a song made in Partsheet and goes on to the next one too.
fn kontrola_save(ev: &Ev, form: &Form) -> Action {
    let id = ev.id();
    if songs::song(id, ev.user.as_ref()).is_none() {
        return error(404, NOT_FOUND);
    }
    let user = editor(ev, id, DENIED_CHECK)?;
    if form.get("vymazat") == Some("on") {
        if !own_song(id) {
            return fail(400, json!({ "error": NOT_OURS }));
        }
        let next = next_after(user, id);
        delete_song(user, id);
        return redirect(303, check_at(ev, next));
    }
    let edit = match clean_edit(form) {
        Ok(edit) => edit,
        Err(e) => return fail(400, json!({ "error": e })),
    };
    let done = form.get("overene") == Some("on");
    let next = if done { next_after(user, id) } else { None };
    save_song(user, &if done { checked(edit) } else { edit }, Some(id));
    if !done {
        return redirect(303, format!("/{}/song/{id}/kontrola", ev.mode()));
    }
    redirect(303, check_at(ev, next))
}

fn check_at(ev: &Ev, next: Option<i64>) -> String {
    match next {
        Some(next) => format!("/{}/song/{next}/kontrola", ev.mode()),
        None => "/kontrola".into(),
    }
}

fn noty_load(ev: &Ev) -> Load {
    let s = song_at(ev)?;
    // not kept in the phone, as the song page is not
    if !s.item.public {
        ev.set_header("x-partsheet-private", "1");
    }
    noty_editor(ev, s.item.id)?;
    Ok(json!({ "id": s.item.id, "title": s.item.title, "public": s.item.public, "notes": notes_of(s.item.id) }))
}

fn noty_save(ev: &Ev, form: &Form) -> Action {
    let id = ev.id();
    if songs::song(id, ev.user.as_ref()).is_none() {
        return error(404, NOT_FOUND);
    }
    let user = noty_editor(ev, id)?;
    let text = form.text("abc");
    let Some(abc) = clean_abc(text) else {
        return fail(400, json!({ "error": "Noty potrebujú aspoň jednu notu a v zápise ABC riadok K: s tóninou.", "abc": text }));
    };
    // notes from a recording (the import tool) say so until someone saves them here
    let from_recording = notes_of(id).is_some_and(|n| n.source.starts_with("Z nahrávky"));
    save_notes(id, Some(&abc), &user.name, if from_recording { "Z nahrávky, opravené" } else { "Napísané v editore" });
    redirect(303, format!("/notes/song/{id}"))
}

fn noty_clear(ev: &Ev, _form: &Form) -> Action {
    let id = ev.id();
    if songs::song(id, ev.user.as_ref()).is_none() {
        return error(404, NOT_FOUND);
    }
    let user = noty_editor(ev, id)?;
    save_notes(id, None, &user.name, "");
    redirect(303, format!("/notes/song/{id}"))
}

fn nova_load(ev: &Ev) -> Load {
    let user = ev.user.as_ref().ok_or_else(|| sign_in_back(ev))?;
    // ?zoznam=<key>: a row of /zoznam, filled in
    let key = ev.q("zoznam").filter(|k| !k.is_empty());
    Ok(json!({
        "zoznam": na_pridanie(user, key.as_deref()),
        "choices": choices(),
        "category": std::env::var("SPEVNIK_CATEGORY").unwrap_or_else(|_| "Duchovné".into()),
    }))
}

/// Anyone signed in may add a song; it is theirs to edit afterwards.
fn nova_save(ev: &Ev, form: &Form) -> Action {
    let user = ev.signed()?;
    let edit = match clean_edit(form) {
        Ok(edit) => edit,
        Err(e) => return fail(400, json!({ "error": e })),
    };
    let id = save_song(user, &edit, None);
    if let Some(key) = ev.q("zoznam").filter(|k| !k.is_empty()) {
        zarad_piesen(user, &key, id, true);
    }
    redirect(303, format!("/{}/song/{id}", ev.mode()))
}

fn kontrola_front(ev: &Ev) -> Load {
    match queue(ev.signed()?).first() {
        Some(first) => redirect(303, format!("/chords/song/{first}/kontrola")),
        None => Ok(json!({})),
    }
}

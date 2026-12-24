//! Port of lib/server/kontrola.ts.
//! Checking a song's words against its recording, side by side: songs tagged „overiť s nahrávkou“ (words taken down from a
//! recording, not from a published text) and songs „na kontrolu“ (public, not finished yet), each with a YouTube video, the
//! ones the user may edit, in title order. Only this file says what „waiting for a check“ is.
use rusqlite::params;

use crate::auth::User;
use crate::db;
use crate::edit::SongEdit;
use crate::js;
use crate::songs::SongListItem;

pub const TAG: &str = "overiť s nahrávkou";

/// Whether a song waits for a check against its recording.
pub fn waiting(s: &SongListItem) -> bool {
    s.tags.iter().any(|t| t.name == TAG) || (s.public && s.needs_review)
}

/// The edit that marks a song checked: no tag, no longer „na kontrolu“.
pub fn checked(mut edit: SongEdit) -> SongEdit {
    edit.needs_review = false;
    edit.tags.retain(|t| t != TAG);
    edit
}

/// Ids of the songs waiting for a check by this user, in title order.
pub fn queue(user: &User) -> Vec<i64> {
    let mut rows = db::all(
        "SELECT s.id, s.title FROM songs s
         WHERE (EXISTS (SELECT 1 FROM song_tags st JOIN tags t ON t.id = st.tag_id WHERE st.song_id = s.id AND t.name = ?)
                OR (s.public = 1 AND s.needs_review = 1))
           AND s.youtube IS NOT NULL AND s.youtube != '' AND (s.owner_id = ? OR ?)",
        params![TAG, user.id, user.admin as i64],
        |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)),
    );
    rows.sort_by(|a, b| js::compare(&a.1, &b.1).then(a.0.cmp(&b.0)));
    rows.into_iter().map(|r| r.0).collect()
}

/// The song after this one in the queue (the queue's first when it is not in it), or None when nothing else is left.
/// Asked before a save that may drop the tag, so the song still has its place.
pub fn next_after(user: &User, id: i64) -> Option<i64> {
    let order = queue(user);
    let rest: Vec<i64> = order.iter().copied().filter(|x| *x != id).collect();
    let first = *rest.first()?;
    Some(match order.iter().position(|x| *x == id) {
        None => first,
        Some(at) => order.get(at + 1).copied().unwrap_or(first),
    })
}

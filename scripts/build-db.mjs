// Builds the Partsheet database from the old site's tables (a Map of table name to rows, as parseDump returns
// them) and applies the data fixes from docs/DESIGN.md ("Čo návrhy odhalili v dátach"). Always writes a fresh file.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { normalizeContent, lyricsOf } from '../packages/engine/src/index.js';

export function buildDatabase(T, out) {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  for (const f of [out, out + '-wal', out + '-shm']) fs.rmSync(f, { force: true });

  const rows = (t) => T.get(t) ?? [];
  const db = new DatabaseSync(out);
  // most rows are short: small pages leave less of the file empty
  db.exec('PRAGMA page_size = 512; PRAGMA foreign_keys = ON;');
  db.exec(fs.readFileSync(path.join(import.meta.dirname, 'schema.sql'), 'utf8'));

  const fixes = { nbsp: 0, quotes: 0, noArtist: 0, mergedTags: 0, droppedLog: 0, droppedTokens: rows('login_tokens').length };
  const insert = (table, obj) => {
    const cols = Object.keys(obj);
    db.prepare(`INSERT INTO ${table} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`).run(...cols.map((c) => obj[c]));
  };
  // a title like `Neopustíš "` lost its pair on import: drop a trailing quote without a partner, or an empty pair
  const stray = (s) => {
    if (s == null) return s;
    const t = String(s);
    if (/\s*""\s*$/.test(t)) { fixes.quotes++; return t.replace(/\s*""\s*$/, ''); }
    if ((t.match(/"/g) ?? []).length % 2 === 1 && /\s*"\s*$/.test(t)) { fixes.quotes++; return t.replace(/\s*"\s*$/, ''); }
    return t;
  };
  const clean = (s) => (s == null ? s : String(s).replace(/[   ]/g, ' ').trim());
  const flag = (v) => (Number(v) ? 1 : 0);

  db.exec('BEGIN');

  for (const u of rows('users')) {
    insert('users', { id: u.id, username: u.username, name: u.name, password_hash: u.password, group_id: u.group_id, created: String(u.date_created), is_admin: flag(u.admin) });
  }
  // the old site keyed a song by the owner's username; Partsheet keys by users.id like songbooks do
  const userId = new Map(rows('users').map((u) => [u.username, u.id]));
  for (const s of rows('user_settings')) {
    insert('user_settings', { user_id: s.user_id, bio: s.bio ?? '', instruments: s.instruments ?? '', detailed_list: flag(s.advanced_view) });
  }
  for (const x of rows('user_xp')) {
    insert('user_xp', { user_id: x.user_id, add_song: x.xp_add_song ?? 0, edit_song: x.xp_edit_song ?? 0, special: x.special_xp ?? 0 });
  }
  for (const c of rows('categories')) insert('categories', { id: c.id, name: c.name });
  for (const i of rows('instruments')) insert('instruments', { id: i.id, name: i.name, is_primary: flag(i.is_primary) });

  // tag groups: the proposal from the design boards; admins re-sort them in Nastavenia > Stránka > Tagy
  const GROUPS = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'seed', 'tag-groups.json'), 'utf8'));
  GROUPS.forEach((g, k) => insert('tag_groups', { id: k + 1, slug: g.slug, name: g.name, color: g.color, position: k }));
  const groupOf = new Map(GROUPS.flatMap((g, k) => g.tags.map((t) => [t, k + 1])));
  // near-duplicates the boards found; the left one survives
  const MERGE = new Map([['pekna', 'pekná'], ['detské', 'detská'], ['pochhmúrna', 'pochmúrna'], ['smutný', 'smutná'], ['balad', 'balada']]);
  const tagId = new Map();
  const tagFor = (name) => {
    let n = name.trim().toLowerCase();
    if (MERGE.has(n)) { n = MERGE.get(n); fixes.mergedTags++; }
    if (!tagId.has(n)) {
      insert('tags', { name: n, group_id: groupOf.get(n) ?? null });
      tagId.set(n, Number(db.prepare('SELECT last_insert_rowid() AS id').get().id));
    }
    return tagId.get(n);
  };
  // seed every grouped tag so import and editor know them even before a public song carries them
  for (const g of GROUPS) for (const t of g.tags) tagFor(t);
  const instrId = new Map(rows('instruments').map((i) => [i.name.toLowerCase(), i.id]));
  const DIFF = new Set(['easy', 'normal', 'hard']);

  for (const s of rows('songs')) {
    const content = normalizeContent(s.content);
    if (content !== String(s.content ?? '').replace(/\r\n?/g, '\n')) fixes.nbsp++;
    const title = stray(clean(s.title)), artist = stray(clean(s.artist)) || null;
    if (!artist) fixes.noArtist++;
    const tagNames = String(s.tags ?? '').split(',').map((t) => t.trim().toLowerCase()).filter(Boolean);
    insert('songs', {
      id: s.id, title, artist, category_id: s.category, capo: s.capo ?? 0, capo_alt: s.capo_alt,
      owner_id: userId.get(s.owner) ?? null, public: flag(s.is_public), nsfw: flag(s.is_nsfw), needs_review: flag(s.is_fixed) ? 0 : 1,
      difficulty: tagNames.find((t) => DIFF.has(t)) ?? null, youtube: s.youtube_link || null, views: s.views ?? 0,
      created: String(s.create_date), modified: String(s.modified_date ?? s.create_date), content,
    });
    insert('songs_fts', { rowid: s.id, title, artist, lyrics: lyricsOf(content) });
    for (const t of new Set(tagNames.filter((t) => !DIFF.has(t)).map(tagFor))) insert('song_tags', { song_id: s.id, tag_id: t });
    for (const name of new Set(String(s.instruments ?? '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean))) {
      if (instrId.has(name)) insert('song_instruments', { song_id: s.id, instrument_id: instrId.get(name) });
    }
  }

  for (const b of rows('songbooks')) {
    insert('songbooks', {
      id: b.id, name: b.name, description: b.description ?? '', owner_id: b.owner, public: flag(b.is_public), group_id: b.group_id,
      created: String(b.create_date), modified: String(b.modified_date), categories: b.categories ?? '', songs: b.songs ?? '',
      song_count: String(b.songs ?? '').split(/[,;\s]+/).filter((x) => x.trim()).length,
    });
  }

  // keep what people did; logins and guest visits (with IP addresses) are noise and personal data
  const KEEP = new Set(['add', 'edit', 'delete', 'new_user', 'Anketa', 'Edited songbook', 'wishlist_add']);
  for (const a of rows('activity_log')) {
    if (!KEEP.has(a.type)) { fixes.droppedLog++; continue; }
    insert('activity', { username: a.username, type: a.type, time: String(a.time), description: a.description ?? '' });
  }

  // everything E0 does not model yet is copied as is, so later stages migrate from this file, not the dump
  for (const t of ['group_list', 'songbook_category_layouts', 'wishlist_songs', 'wishlist_song_likes', 'wishlist_songbooks', 'wishlist_songbook_likes', 'vysledky_ankety_25']) {
    const r = rows(t);
    if (!r.length) continue;
    const cols = Object.keys(r[0]);
    db.exec(`CREATE TABLE legacy_${t} (${cols.map((c) => `"${c}"`).join(',')})`);
    const st = db.prepare(`INSERT INTO legacy_${t} VALUES (${cols.map(() => '?').join(',')})`);
    for (const x of r) st.run(...cols.map((c) => x[c]));
  }

  db.exec("INSERT INTO songs_fts(songs_fts) VALUES ('optimize')");
  db.exec('COMMIT');
  db.exec('PRAGMA optimize');
  db.exec('VACUUM');

  const count = (t) => db.prepare(`SELECT count(*) AS n FROM ${t}`).get().n;
  console.log(`${out}`);
  console.log(`users ${count('users')}, songs ${count('songs')}, tags ${count('tags')} (${count('tags WHERE group_id IS NOT NULL')} in groups), songbooks ${count('songbooks')}, activity ${count('activity')}`);
  console.log(`fixed: ${fixes.nbsp} songs with odd spaces, ${fixes.quotes} stray quotes, ${fixes.mergedTags} merged tag uses; ` +
    `${fixes.noArtist} songs without artist (triage with Karol), dropped ${fixes.droppedLog} login/guest log rows and ${fixes.droppedTokens} login tokens`);
  db.close();
}

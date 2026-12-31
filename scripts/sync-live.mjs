// node scripts/sync-live.mjs <dump.sql> [out.sqlite] [--add other.sqlite]...
// Builds the Partsheet database with the songs of one category: as spevnik.mustangy.sk shows them now, plus the
// category's private songs from the dump and the category's songs from other Partsheet databases (--add).
// The old site has no API, so it reads what any visitor sees: the public song list of the category, page by page,
// and the songs themselves in batches through the endpoint the site's own PDF export uses. Neither counts as a view.
// The dump gives what those two do not show: users, songbooks, YouTube links, dates and the 18+ flag.
//
// Exit code 0 when the database changed, 75 when the songs, local songs and local songbooks are the same as last time, anything else on failure.
// A song the site no longer lists drops out; a song the site lists but the dump does not know comes in.
// Private songs are visible only to their owner. With SPEVNIK_USER and SPEVNIK_PASSWORD_FILE it logs in as that owner
// and takes the owner's private songs of the category from the site too (never anyone else's, even for an admin);
// without them it takes them from the dump as it was exported. A song from the dump or an added database that has
// the same title and artist as one already in is a copy and stays out.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { parseDump } from './mysql-dump.mjs';
import { buildDatabase } from './build-db.mjs';

const SITE = process.env.SPEVNIK_URL ?? 'https://spevnik.mustangy.sk';
const CATEGORY = process.env.SPEVNIK_CATEGORY ?? 'Duchovné';
const HEADERS = { 'user-agent': 'Partsheet sync (partsheet.dvoriste.xyz)' };
const BATCH = 25;
const USER = process.env.SPEVNIK_USER;
const PASSWORD_FILE = process.env.SPEVNIK_PASSWORD_FILE;
let cookie = '';

const args = process.argv.slice(2);
const added = [];
const positional = [];
for (let i = 0; i < args.length; i++) (args[i] === '--add' ? added.push(args[++i]) : positional.push(args[i]));
const [dumpPath, outArg] = positional;
if (!dumpPath || added.includes(undefined)) {
  console.error('usage: node scripts/sync-live.mjs <dump.sql> [out.sqlite] [--add other.sqlite]...');
  process.exit(1);
}
const out = path.resolve(outArg ?? path.join(import.meta.dirname, '..', 'data', 'duchovne.sqlite'));
// remembers when a song was first seen or last changed, so dates stay put between runs
const statePath = out.replace(/\.sqlite$/, '') + '.state.json';

const get = async (url, init) => {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { ...init, headers: { ...HEADERS, ...(cookie && { cookie }), ...init?.headers }, signal: AbortSignal.timeout(30_000) });
      if (!res.ok) throw new Error(`${res.status} ${url}`);
      return res;
    } catch (e) {
      if (attempt === 3) throw e;
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
};

const T = parseDump(fs.readFileSync(dumpPath, 'utf8'));
const category = (T.get('categories') ?? []).find((c) => c.name === CATEGORY);
if (!category) throw new Error(`the dump has no category ${CATEGORY}`);

/** Logs in as the owner; from then on the list and the endpoint answer as they do to the owner. */
async function login() {
  const password = fs.readFileSync(PASSWORD_FILE, 'utf8').replace(/\r?\n$/, '');
  const res = await fetch(`${SITE}/user_settings.php`, {
    method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(30_000),
    headers: { ...HEADERS, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ username: USER, password, submit: 'Login' })
  });
  cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).find((c) => c.startsWith('PHPSESSID=')) ?? '';
  const page = cookie ? await (await get(`${SITE}/user_settings.php`)).text() : '';
  if (!/log ?out/i.test(page)) throw new Error(`could not log in to ${SITE} as ${USER}; keeping the old database`);
}

/** Every song of the category this visitor may see, with its view count, as the list on songs.php shows it. */
async function listed(extra = '') {
  const songs = new Map();
  for (let page = 1; page < 200; page++) {
    const html = await (await get(`${SITE}/songs.php?category=${category.id}${extra}&page=${page}`)).text();
    const items = [...html.matchAll(/<div class='song-list-item' data-id='(\d+)'>.*?bi-eye'><\/i>\s*(\d+)/gs)];
    for (const [, id, views] of items) songs.set(Number(id), Number(views));
    if (!items.length || !html.includes(`page=${page + 1}'`)) break;
  }
  return songs;
}

// what anyone sees, then what the owner sees
const views = await listed();
if (!views.size) throw new Error(`${SITE} lists no songs in ${CATEGORY}; keeping the old database`);
if (USER) await login();
const visible = USER ? await listed() : views;
const unfinished = await listed('&finished=0');

let live = [];
const ids = [...visible.keys()];
for (let i = 0; i < ids.length; i += BATCH) {
  const res = await get(`${SITE}/php/get_songs_by_ids_extended.php`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ids: ids.slice(i, i + BATCH) })
  });
  live.push(...(await res.json()).filter((s) => views.has(Number(s.id)) || (USER && s.owner?.username === USER)));
}

const dumpSongs = T.get('songs') ?? [];
const plain = (t) => String(t ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const taken = new Map();
const take = (s) => taken.set(plain(s.title), [...(taken.get(plain(s.title)) ?? []), plain(s.artist)]);
// "ESPÉ" and "Martin Mitro - Espé" are the same artist
const sameArtist = (a, b) => !a || !b || a.includes(b) || b.includes(a);
const isCopy = (s) => (taken.get(plain(s.title)) ?? []).some((a) => sameArtist(a, plain(s.artist)));
const extra = [];
const copies = [];
const add = (s) => { if (isCopy(s)) copies.push(`${s.id} ${s.title}`); else { take(s); extra.push(s); } };
// the owner's private songs are often a working copy of a public one
const fromLive = new Set(live);
const mine = live.filter((s) => !views.has(Number(s.id)));
live = live.filter((s) => views.has(Number(s.id)));
live.forEach(take);
mine.forEach(add);

for (const s of dumpSongs) {
  if (USER || Number(s.category) !== Number(category.id) || Number(s.is_public) || views.has(Number(s.id))) continue;
  add({ ...s, id: Number(s.id), owner: { username: s.owner }, views: Number(s.views ?? 0), fixed: !!Number(s.is_fixed) });
}
// each added database gets its own id range, so its songs keep the same address from run to run
added.forEach((file, k) => {
  const db = new DatabaseSync(file, { readOnly: true });
  const rows = db.prepare(`SELECT s.*, coalesce(u.username, s.owner_id) AS username,
      (SELECT group_concat(t.name) FROM song_tags st JOIN tags t ON t.id = st.tag_id WHERE st.song_id = s.id) AS tags,
      (SELECT group_concat(i.name) FROM song_instruments si JOIN instruments i ON i.id = si.instrument_id WHERE si.song_id = s.id) AS instruments
    FROM songs s JOIN categories c ON c.id = s.category_id LEFT JOIN users u ON u.id = s.owner_id
    WHERE c.name = ? ORDER BY s.id`).all(CATEGORY);
  for (const r of rows) {
    add({
      id: (k + 1) * 100_000 + r.id, title: r.title, artist: r.artist, content: r.content, tags: r.tags, difficulty: r.difficulty,
      capo: r.capo, capo_alt: r.capo_alt, instruments: r.instruments, owner: { username: r.username }, views: r.views ?? 0,
      fixed: !r.needs_review, youtube_link: r.youtube, is_nsfw: r.nsfw, create_date: r.created, modified_date: r.modified
    });
  }
  db.close();
});

// songs made or fixed only for Partsheet: data/local-songs.json. An entry with the id of a song already in replaces
// the fields it gives (the source is no longer read for them); any other entry is a new song, ids from 900001;
// { id, deleted: true } is a song deleted in Partsheet.
const localSongsPath = path.join(path.dirname(out), 'local-songs.json');
const localSongs = fs.existsSync(localSongsPath) ? JSON.parse(fs.readFileSync(localSongsPath, 'utf8')) : [];
const localById = new Map(localSongs.map((l) => [l.id, l]));
// accounts people made themselves (lib/server/ucty.ts): data/ucty.json. They keep their passwords; a name the dump has too stays its
const uctyPath = path.join(path.dirname(out), 'ucty.json');
const vDumpe = new Set((T.get('users') ?? []).map((u) => u.username));
const ucty = (fs.existsSync(uctyPath) ? JSON.parse(fs.readFileSync(uctyPath, 'utf8')) : []).filter((u) => !vDumpe.has(u.username));
const usernames = new Set([...vDumpe, ...ucty.map((u) => u.username)]);
for (const { source, ...l } of localSongs) {
  // a song deleted in Partsheet (lib/server/edit.ts deleteSong): its entry only keeps the id taken
  if (l.deleted) continue;
  if (l.owner && !usernames.has(l.owner)) throw new Error(`local-songs.json: song ${l.id} has owner ${l.owner}, who is not a user in the dump nor in ucty.json`);
  const song = [...live, ...extra].find((s) => Number(s.id) === l.id);
  if (song) Object.assign(song, l.owner ? { ...l, owner: { username: l.owner } } : l);
  else {
    const s = { capo: 0, capo_alt: null, fixed: true, views: 0, ...l, owner: { username: l.owner } };
    take(s);
    extra.push(s);
  }
}

const state = fs.existsSync(statePath) ? JSON.parse(fs.readFileSync(statePath, 'utf8')) : {};
const previous = state._fingerprint;
// the old site writes local time
const now = new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Bratislava' });
const fromDump = new Map(dumpSongs.map((s) => [Number(s.id), s]));
const users = T.get('users') ?? [];
const known = new Set([...users, ...ucty].map((u) => u.username));

const songs = [...live, ...extra].map((s) => {
  const id = Number(s.id);
  // a song from the live site takes what the site does not show from the dump; the others carry it themselves
  const old = fromLive.has(s) ? fromDump.get(id) : s;
  const tags = [s.tags, s.difficulty].filter(Boolean).join(',');
  const given = localById.get(id);
  const cat = given?.category ?? s.category ?? category.id;
  const hash = crypto.createHash('sha1').update(JSON.stringify([s.title, s.artist, s.content, tags, s.capo, s.instruments, cat])).digest('hex');
  const seen = state[id];
  // dates written in local-songs.json win over the remembered ones
  const modified = given?.modified_date ?? (!seen ? (old?.modified_date ?? old?.create_date ?? now) : seen.hash === hash ? seen.modified : now);
  state[id] = { hash, modified, created: given?.create_date ?? seen?.created ?? old?.create_date ?? now };
  if (s.owner?.username && !known.has(s.owner.username)) {
    known.add(s.owner.username);
    users.push({ id: s.owner.id, username: s.owner.username, name: s.owner.name, password: '', group_id: null, date_created: now, admin: 0 });
  }
  return {
    id, title: s.title, artist: s.artist, content: s.content, capo: s.capo, capo_alt: s.capo_alt, owner: s.owner?.username ?? null,
    tags, instruments: s.instruments, category: cat, is_public: given && 'is_public' in given ? given.is_public : 1, is_fixed: (s.fixed ?? !unfinished.has(id)) ? 1 : 0,
    // what Partsheet's editor set in local-songs.json wins over the dump here too
    is_nsfw: given && 'is_nsfw' in given ? given.is_nsfw : (old?.is_nsfw ?? 0),
    youtube_link: given && 'youtube_link' in given ? given.youtube_link : (old?.youtube_link ?? null), views: s.views ?? visible.get(id), create_date: state[id].created, modified_date: state[id].modified
  };
});
const kept = new Set(songs.map((s) => s.id));
for (const id of Object.keys(state)) if (!id.startsWith('_') && !kept.has(Number(id))) delete state[id];

// the site is public and has no login yet: no password hashes but those of ucty.json, no activity log, no private songbooks or wishlists
T.set('songs', songs);
T.set('users', [...users.map((u) => ({ ...u, password: '' })), ...ucty.map((u) => ({ id: u.id, username: u.username, name: u.username, password: u.hash, group_id: null, date_created: u.kedy, admin: 0 }))]);
// songbooks made or changed in Partsheet (lib/server/songbookEdit.ts): data/local-songbooks.json, rows like the dump's;
// one with the id of a dump's songbook replaces it, and one with is_public 0 was removed
const localPath = path.join(path.dirname(out), 'local-songbooks.json');
const local = fs.existsSync(localPath) ? JSON.parse(fs.readFileSync(localPath, 'utf8')) : [];
const books = new Map((T.get('songbooks') ?? []).map((b) => [Number(b.id), b]));
for (const b of local) books.set(Number(b.id), { ...books.get(Number(b.id)), ...b });
T.set('songbooks', [...books.values()].filter((b) => Number(b.is_public)));
for (const t of ['activity_log', 'login_tokens', 'wishlist_songs', 'wishlist_song_likes', 'wishlist_songbooks', 'wishlist_songbook_likes', 'vysledky_ankety_25']) T.delete(t);

// the engine derives the lyrics and search text, so a change to it rebuilds the database too
const engine = ['chords.js', 'lyrics.js'].map((f) => fs.readFileSync(new URL(`../packages/engine/src/${f}`, import.meta.url), 'utf8'));
const fingerprint = crypto.createHash('sha1').update(JSON.stringify([songs.map((s) => [s.id, state[s.id].hash, s.is_fixed]).sort((a, b) => a[0] - b[0]), local, localSongs, engine, ...(ucty.length ? [ucty] : [])])).digest('hex');
if (fs.existsSync(out) && previous === fingerprint) {
  console.log(`${CATEGORY}: ${songs.length} songs, nothing changed`);
  process.exit(75);
}
state._fingerprint = fingerprint;

// build next to the live file and swap it in at once, so the site never opens half a database
const tmp = out + '.new';
buildDatabase(T, tmp);
for (const f of [out + '-wal', out + '-shm']) fs.rmSync(f, { force: true });
fs.renameSync(tmp, out);
fs.writeFileSync(statePath, JSON.stringify(state));
console.log(`${CATEGORY}: ${songs.length} songs, ${live.length} public and ${extra.filter((s) => fromLive.has(s)).length} private from ${SITE}, ${extra.filter((s) => !fromLive.has(s)).length} from the dump or added, ${copies.length} copies left out -> ${out}`);

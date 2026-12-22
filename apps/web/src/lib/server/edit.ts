import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { lyricsOf, normalizeContent } from '@partsheet/engine';
import { all, dbFile, one } from './db.ts';
import type { User } from './auth.ts';
import type { Difficulty } from './songs.ts';
import { songChanged } from './premietanie.ts';
import { TAG } from './kontrola.ts';
import { piesenUlozena } from './zoznam.ts';

// A song saved in Partsheet goes to two places: data/local-songs.json, which scripts/sync-live.mjs lays over
// the songs from spevnik.mustangy.sk at every sync (so the weekly sync keeps it), and the live database, so it
// shows at once. The old site does not learn about it.
const overlayFile = path.join(path.dirname(dbFile), 'local-songs.json');
const FIRST_NEW = 900_001;

export type SongEdit = {
	title: string; artist: string | null; content: string; needsReview: boolean; public: boolean;
	difficulty: Difficulty | null; instruments: string[]; tags: string[]; youtube: string | null; nsfw: boolean; capo: number;
	category?: string | null;
};
// the fields as the old site's songs are written, which scripts/sync-live.mjs lays over them
type Entry = { id: number; title?: string; artist?: string | null; content?: string; owner?: string; fixed?: boolean;
	tags?: string; difficulty?: Difficulty | null; instruments?: string; youtube_link?: string | null; is_nsfw?: number; is_public?: number; capo?: number;
	category?: number | null;
	create_date?: string; modified_date?: string; source?: string; deleted?: boolean };

const DIFFICULTIES = new Set<string>(['easy', 'normal', 'hard']);

// Accepts YouTube links (watch, shorts, live, clip, youtu.be) and any other http(s) reference link that songs from
// spevnik.mustangy.sk carry (mladeznickyspevnik.sk, kapucini.sk, …), rejecting javascript:/ftp:/broken text.
function cleanLink(raw: string): string | null {
	if (raw.length > 300 || /\s/.test(raw)) return null;
	const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;
	try {
		const u = new URL(withScheme);
		if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
		if (!u.hostname.includes('.')) return null;
		return withScheme;
	} catch {
		return null;
	}
}

/** What a song can carry: every instrument, tag and category the database knows, tags with their group's colour. */
export function editChoices() {
	return {
		instruments: all<{ name: string }>('SELECT name FROM instruments ORDER BY is_primary DESC, id').map((i) => i.name),
		tags: all<{ name: string; color: string | null }>(
			'SELECT t.name, g.color FROM tags t LEFT JOIN tag_groups g ON g.id = t.group_id ORDER BY t.name'),
		categories: all<{ name: string }>('SELECT name FROM categories ORDER BY id').map((c) => c.name)
	};
}

// the old site and the sync write local time
const now = () => new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Bratislava' });

export function cleanEdit(form: FormData): SongEdit | string {
	const title = String(form.get('title') ?? '').trim();
	const artist = String(form.get('artist') ?? '').trim() || null;
	// trailing spaces on a line and blank lines at the end carry nothing; spaces inside keep the chords in place
	const content = normalizeContent(String(form.get('content') ?? '')).split('\n').map((l) => l.trimEnd()).join('\n').replace(/^\n+|\n+$/g, '');
	if (!title) return 'Pieseň potrebuje názov.';
	if (!content) return 'Pieseň potrebuje text.';
	if (title.length > 200 || (artist?.length ?? 0) > 200 || content.length > 20_000) return 'Toto je na pieseň priveľa textu.';
	const difficulty = String(form.get('difficulty') ?? '');
	const youtubeRaw = String(form.get('youtube') ?? '').trim();
	const youtube = youtubeRaw ? cleanLink(youtubeRaw) : null;
	if (youtubeRaw && !youtube) return 'Odkaz nevyzerá ako platná webová adresa.';
	const capo = Number(form.get('capo') ?? 0);
	if (!Number.isInteger(capo) || capo < 0 || capo > 11) return 'Capo je od 0 do 11.';
	// only what the database knows: a stray name from an old form is left out, not made up
	const known = editChoices();
	const pick = (name: string, from: string[]) => [...new Set(form.getAll(name).map(String))].filter((x) => from.includes(x));
	const catRaw = String(form.get('category') ?? '').trim();
	const category = catRaw ? known.categories.find((c) => c.toLowerCase() === catRaw.toLowerCase()) : undefined;
	return {
		// Viditeľnosť as the old site has it: public, review (seen, not finished) or private
		title, artist, content, needsReview: form.get('visibility') === 'review', public: form.get('visibility') !== 'private',
		difficulty: DIFFICULTIES.has(difficulty) ? (difficulty as Difficulty) : null,
		instruments: pick('instruments', known.instruments), tags: pick('tags', known.tags.map((t) => t.name)),
		youtube, nsfw: form.get('nsfw') === 'on', capo,
		...(category ? { category } : {})
	};
}

function readOverlay(): Entry[] {
	return fs.existsSync(overlayFile) ? JSON.parse(fs.readFileSync(overlayFile, 'utf8')) : [];
}
function writeOverlay(entries: Entry[]) {
	const tmp = `${overlayFile}.${process.pid}.tmp`;
	fs.writeFileSync(tmp, JSON.stringify(entries, null, 2) + '\n');
	fs.renameSync(tmp, overlayFile);
}

/** Saves a song; without an id it is a new one. Returns its id. */
export function saveSong(user: User, edit: SongEdit, id?: number): number {
	const at = now();
	const lyrics = lyricsOf(edit.content);
	const entries = readOverlay();
	const db = new DatabaseSync(dbFile);
	const nova = !id;
	let overena = false;
	let categoryId: number | null = null;
	try {
		db.exec('BEGIN IMMEDIATE');
		const resolveCategory = (name: string | null | undefined) => {
			if (!name) return null;
			return (db.prepare('SELECT id FROM categories WHERE lower(name) = lower(?)').get(name.trim()) as { id: number } | undefined)?.id ?? null;
		};
		if (id) {
			const old = db.prepare('SELECT title, artist, lyrics, category_id, needs_review FROM songs WHERE id = ?').get(id) as { title: string; artist: string | null; lyrics: string; category_id: number | null; needs_review: number } | undefined;
			if (!old) throw new Error(`no song ${id}`);
			// a private song saved in the editor is not „na kontrolu“ either, but nobody has checked it
			overena = !!old.needs_review && !edit.needsReview && edit.public;
			categoryId = edit.category !== undefined ? (resolveCategory(edit.category) ?? old.category_id) : old.category_id;
			db.prepare("INSERT INTO songs_fts(songs_fts, rowid, title, artist, lyrics) VALUES('delete', ?, ?, ?, ?)").run(id, old.title, old.artist, old.lyrics);
			db.prepare(`UPDATE songs SET title = ?, artist = ?, category_id = ?, content = ?, lyrics = ?, needs_review = ?, public = ?, difficulty = ?, youtube = ?, nsfw = ?,
				capo = ?, modified = ? WHERE id = ?`)
				.run(edit.title, edit.artist, categoryId, edit.content, lyrics, edit.needsReview ? 1 : 0, edit.public ? 1 : 0, edit.difficulty, edit.youtube, edit.nsfw ? 1 : 0, edit.capo, at, id);
		} else {
			const taken = Math.max(FIRST_NEW - 1, ...entries.map((e) => e.id), Number((db.prepare('SELECT max(id) AS m FROM songs').get() as { m: number }).m));
			id = Math.max(FIRST_NEW, taken + 1);
			categoryId = resolveCategory(edit.category) ?? resolveCategory(process.env.SPEVNIK_CATEGORY ?? 'Duchovné');
			db.prepare(`INSERT INTO songs (id, title, artist, category_id, owner_id, public, needs_review, difficulty, youtube, nsfw, capo,
				created, modified, content, lyrics) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
				.run(id, edit.title, edit.artist, categoryId, user.id, edit.public ? 1 : 0, edit.needsReview ? 1 : 0, edit.difficulty, edit.youtube, edit.nsfw ? 1 : 0,
					edit.capo, at, at, edit.content, lyrics);
		}
		db.prepare('DELETE FROM song_tags WHERE song_id = ?').run(id);
		db.prepare('DELETE FROM song_instruments WHERE song_id = ?').run(id);
		for (const t of edit.tags) db.prepare('INSERT INTO song_tags (song_id, tag_id) SELECT ?, id FROM tags WHERE name = ?').run(id, t);
		for (const i of edit.instruments) db.prepare('INSERT INTO song_instruments (song_id, instrument_id) SELECT ?, id FROM instruments WHERE name = ?').run(id, i);
		db.prepare('INSERT INTO songs_fts(rowid, title, artist, lyrics) VALUES (?, ?, ?, ?)').run(id, edit.title, edit.artist, lyrics);

		const entry: Entry = entries.find((e) => e.id === id) ?? { id };
		if (!entries.includes(entry)) {
			entries.push(entry);
			if (id >= FIRST_NEW) Object.assign(entry, { owner: user.username, create_date: at });
		}
		Object.assign(entry, { title: edit.title, artist: edit.artist, content: edit.content, fixed: !edit.needsReview, modified_date: at,
			tags: edit.tags.join(','), difficulty: edit.difficulty, instruments: edit.instruments.join(','), youtube_link: edit.youtube,
			is_nsfw: edit.nsfw ? 1 : 0, is_public: edit.public ? 1 : 0, capo: edit.capo,
			...(categoryId !== null ? { category: categoryId } : {}),
			source: `upravené v Partsheete: ${user.username}, ${at}` });
		writeOverlay(entries);
		db.exec('COMMIT');
	} catch (e) {
		if (db.isTransaction) db.exec('ROLLBACK');
		throw e;
	} finally {
		db.close();
	}
	songChanged(id);
	piesenUlozena(user, id, { nova, overena });
	return id;
}

/** Marks a song checked with its recording, or back „na kontrolu“, without the editor (/zoznam): its words stay as they are. */
export function setChecked(user: User, id: number, checked: boolean) {
	const at = now();
	const entries = readOverlay();
	const db = new DatabaseSync(dbFile);
	try {
		db.exec('BEGIN IMMEDIATE');
		const old = db.prepare('SELECT needs_review FROM songs WHERE id = ?').get(id) as { needs_review: number } | undefined;
		if (!old) throw new Error(`no song ${id}`);
		if (!old.needs_review === checked) { db.exec('ROLLBACK'); return; }
		db.prepare('UPDATE songs SET needs_review = ?, modified = ? WHERE id = ?').run(checked ? 0 : 1, at, id);
		const entry: Entry = entries.find((e) => e.id === id) ?? { id };
		if (!entries.includes(entry)) entries.push(entry);
		if (checked && db.prepare('DELETE FROM song_tags WHERE song_id = ? AND tag_id IN (SELECT id FROM tags WHERE name = ?)').run(id, TAG).changes) {
			entry.tags = (db.prepare('SELECT t.name FROM song_tags st JOIN tags t ON t.id = st.tag_id WHERE st.song_id = ?').all(id) as { name: string }[]).map((t) => t.name).join(',');
		}
		Object.assign(entry, { fixed: checked, modified_date: at, source: `upravené v Partsheete: ${user.username}, ${at}` });
		writeOverlay(entries);
		db.exec('COMMIT');
	} catch (e) {
		if (db.isTransaction) db.exec('ROLLBACK');
		throw e;
	} finally {
		db.close();
	}
	songChanged(id);
	piesenUlozena(user, id, { overena: checked });
}

/** Whether a song was made in Partsheet, not taken from spevnik.mustangy.sk (whose songs the sync brings back). */
export const ownSong = (id: number) => id >= FIRST_NEW;

/** Deletes a song made in Partsheet. Its entry in local-songs.json becomes { id, deleted: true }: the sync leaves it
 * out and a new song does not get its id, which notes and songbooks may still name. */
export function deleteSong(user: User, id: number) {
	if (!ownSong(id)) throw new Error(`song ${id} is from spevnik.mustangy.sk`);
	const entries = readOverlay();
	const db = new DatabaseSync(dbFile);
	try {
		db.exec('BEGIN IMMEDIATE');
		const old = db.prepare('SELECT title, artist, lyrics FROM songs WHERE id = ?').get(id) as { title: string; artist: string | null; lyrics: string } | undefined;
		if (old) db.prepare("INSERT INTO songs_fts(songs_fts, rowid, title, artist, lyrics) VALUES('delete', ?, ?, ?, ?)").run(id, old.title, old.artist, old.lyrics);
		db.prepare('DELETE FROM song_tags WHERE song_id = ?').run(id);
		db.prepare('DELETE FROM song_instruments WHERE song_id = ?').run(id);
		db.prepare('DELETE FROM songs WHERE id = ?').run(id);
		const gone: Entry = { id, deleted: true, modified_date: now(), source: `vymazané v Partsheete: ${user.username}, ${now()}` };
		const at = entries.findIndex((e) => e.id === id);
		if (at >= 0) entries[at] = gone;
		else entries.push(gone);
		writeOverlay(entries);
		db.exec('COMMIT');
	} catch (e) {
		if (db.isTransaction) db.exec('ROLLBACK');
		throw e;
	} finally {
		db.close();
	}
	songChanged(id);
}

export const ownerOf = (id: number) => one<{ owner_id: number | null }>('SELECT owner_id FROM songs WHERE id = ?', id)?.owner_id ?? null;

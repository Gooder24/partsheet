import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { lyricsOf, normalizeContent } from '@partsheet/engine';
import { all, dbFile, one } from './db.ts';
import type { User } from './auth.ts';
import type { Difficulty } from './songs.ts';
import { piesenUlozena } from './zoznam.ts';

// A song saved in Partsheet goes to two places: data/local-songs.json, which scripts/sync-live.mjs lays over
// the songs from spevnik.mustangy.sk at every sync (so the weekly sync keeps it), and the live database, so it
// shows at once. The old site does not learn about it.
const overlayFile = path.join(path.dirname(dbFile), 'local-songs.json');
// Dvorište: every correction a person makes, the song before and after, one JSON line each; the import learns its
// rules from them (preferencie.md in the parody project)
const correctionsFile = path.join(path.dirname(dbFile), 'opravy.jsonl');
const FIRST_NEW = 900_001;

export type SongEdit = {
	title: string; artist: string | null; content: string; needsReview: boolean; public: boolean;
	difficulty: Difficulty | null; instruments: string[]; tags: string[]; youtube: string | null; nsfw: boolean; capo: number;
};
// the fields as the old site's songs are written, which scripts/sync-live.mjs lays over them
type Entry = { id: number; title?: string; artist?: string | null; content?: string; owner?: string; fixed?: boolean;
	tags?: string; difficulty?: Difficulty | null; instruments?: string; youtube_link?: string | null; is_nsfw?: number; is_public?: number; capo?: number;
	create_date?: string; modified_date?: string; source?: string };

const DIFFICULTIES = new Set<string>(['easy', 'normal', 'hard']);
// youtube.com/watch?v=…, youtu.be/…, music.youtube.com, with or without https://
const YOUTUBE = /^(https?:\/\/)?((www|m|music)\.)?(youtube\.com\/(watch\?|shorts\/|live\/)|youtu\.be\/)\S+$/i;

/** What a song can carry: every instrument and tag the database knows, tags with their group's colour. */
export function editChoices() {
	return {
		instruments: all<{ name: string }>('SELECT name FROM instruments ORDER BY is_primary DESC, id').map((i) => i.name),
		tags: all<{ name: string; color: string | null }>(
			'SELECT t.name, g.color FROM tags t LEFT JOIN tag_groups g ON g.id = t.group_id ORDER BY t.name')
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
	const youtube = String(form.get('youtube') ?? '').trim() || null;
	if (youtube && (!YOUTUBE.test(youtube) || youtube.length > 300)) return 'YouTube odkaz nevyzerá ako odkaz na video z YouTube.';
	const capo = Number(form.get('capo') ?? 0);
	if (!Number.isInteger(capo) || capo < 0 || capo > 11) return 'Capo je od 0 do 11.';
	// only what the database knows: a stray name from an old form is left out, not made up
	const known = editChoices();
	const pick = (name: string, from: string[]) => [...new Set(form.getAll(name).map(String))].filter((x) => from.includes(x));
	return {
		// Viditeľnosť as the old site has it: public, review (seen, not finished) or private
		title, artist, content, needsReview: form.get('visibility') === 'review', public: form.get('visibility') !== 'private',
		difficulty: DIFFICULTIES.has(difficulty) ? (difficulty as Difficulty) : null,
		instruments: pick('instruments', known.instruments), tags: pick('tags', known.tags.map((t) => t.name)),
		youtube: youtube && !/^https?:/i.test(youtube) ? `https://${youtube}` : youtube, nsfw: form.get('nsfw') === 'on', capo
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
	try {
		db.exec('BEGIN IMMEDIATE');
		if (id) {
			const old = db.prepare('SELECT title, artist, lyrics, content, needs_review FROM songs WHERE id = ?').get(id) as { title: string; artist: string | null; lyrics: string; content: string; needs_review: number } | undefined;
			if (!old) throw new Error(`no song ${id}`);
			// a private song saved in the editor is not „na kontrolu“ either, but nobody has checked it
			overena = !!old.needs_review && !edit.needsReview && edit.public;
			if (old.title !== edit.title || old.content !== edit.content || !!old.needs_review !== edit.needsReview)
				fs.appendFileSync(correctionsFile, JSON.stringify({ id, at, user: user.username, checked: !edit.needsReview,
					before: { title: old.title, content: old.content }, after: { title: edit.title, content: edit.content } }) + '\n');
			db.prepare("INSERT INTO songs_fts(songs_fts, rowid, title, artist, lyrics) VALUES('delete', ?, ?, ?, ?)").run(id, old.title, old.artist, old.lyrics);
			db.prepare(`UPDATE songs SET title = ?, artist = ?, content = ?, lyrics = ?, needs_review = ?, public = ?, difficulty = ?, youtube = ?, nsfw = ?,
				capo = ?, modified = ?, chord_checks = NULL WHERE id = ?`)
				.run(edit.title, edit.artist, edit.content, lyrics, edit.needsReview ? 1 : 0, edit.public ? 1 : 0, edit.difficulty, edit.youtube, edit.nsfw ? 1 : 0, edit.capo, at, id);
		} else {
			const taken = Math.max(FIRST_NEW - 1, ...entries.map((e) => e.id), Number((db.prepare('SELECT max(id) AS m FROM songs').get() as { m: number }).m));
			id = Math.max(FIRST_NEW, taken + 1);
			const category = (db.prepare("SELECT id FROM categories WHERE name = ?").get(process.env.SPEVNIK_CATEGORY ?? 'Duchovné') as { id: number } | undefined)?.id ?? null;
			db.prepare(`INSERT INTO songs (id, title, artist, category_id, owner_id, public, needs_review, difficulty, youtube, nsfw, capo,
				created, modified, content, lyrics) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
				.run(id, edit.title, edit.artist, category, user.id, edit.public ? 1 : 0, edit.needsReview ? 1 : 0, edit.difficulty, edit.youtube, edit.nsfw ? 1 : 0,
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
			source: `upravené v Dvorišti: ${user.username}, ${at}` });
		writeOverlay(entries);
		db.exec('COMMIT');
	} catch (e) {
		if (db.isTransaction) db.exec('ROLLBACK');
		throw e;
	} finally {
		db.close();
	}
	piesenUlozena(user, id, { nova, overena });
	return id;
}

/** Marks a song checked by a person or back to unchecked, without the editor: only needs_review changes. */
export function setChecked(user: User, id: number, checked: boolean) {
	const at = now();
	const entries = readOverlay();
	const db = new DatabaseSync(dbFile);
	try {
		db.exec('BEGIN IMMEDIATE');
		const old = db.prepare('SELECT title, content, needs_review FROM songs WHERE id = ?').get(id) as { title: string; content: string; needs_review: number } | undefined;
		if (!old) throw new Error(`no song ${id}`);
		if (!old.needs_review === checked) { db.exec('ROLLBACK'); return; }
		// the import learns from this too: a song checked as it is was right
		fs.appendFileSync(correctionsFile, JSON.stringify({ id, at, user: user.username, checked,
			before: { title: old.title, content: old.content }, after: { title: old.title, content: old.content } }) + '\n');
		db.prepare('UPDATE songs SET needs_review = ?, modified = ? WHERE id = ?').run(checked ? 0 : 1, at, id);
		const entry: Entry = entries.find((e) => e.id === id) ?? { id };
		if (!entries.includes(entry)) entries.push(entry);
		Object.assign(entry, { fixed: checked, modified_date: at, source: `upravené v Dvorišti: ${user.username}, ${at}` });
		writeOverlay(entries);
		db.exec('COMMIT');
	} catch (e) {
		if (db.isTransaction) db.exec('ROLLBACK');
		throw e;
	} finally {
		db.close();
	}
	piesenUlozena(user, id, { overena: checked });
}

export const ownerOf = (id: number) => one<{ owner_id: number | null }>('SELECT owner_id FROM songs WHERE id = ?', id)?.owner_id ?? null;

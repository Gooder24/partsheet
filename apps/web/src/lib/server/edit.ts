import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { lyricsOf, normalizeContent } from '@partsheet/engine';
import { dbFile, one } from './db.ts';
import type { User } from './auth.ts';

// A song saved in Partsheet goes to two places: data/local-songs.json, which scripts/sync-live.mjs lays over
// the songs from spevnik.mustangy.sk at every sync (so the weekly sync keeps it), and the live database, so it
// shows at once. The old site does not learn about it.
const overlayFile = path.join(path.dirname(dbFile), 'local-songs.json');
const FIRST_NEW = 900_001;

export type SongEdit = { title: string; artist: string | null; content: string; needsReview: boolean };
type Entry = { id: number; title?: string; artist?: string | null; content?: string; owner?: string; fixed?: boolean;
	create_date?: string; modified_date?: string; source?: string };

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
	return { title, artist, content, needsReview: form.get('needsReview') === 'on' };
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
	try {
		db.exec('BEGIN IMMEDIATE');
		if (id) {
			const old = db.prepare('SELECT title, artist, lyrics FROM songs WHERE id = ?').get(id) as { title: string; artist: string | null; lyrics: string } | undefined;
			if (!old) throw new Error(`no song ${id}`);
			db.prepare("INSERT INTO songs_fts(songs_fts, rowid, title, artist, lyrics) VALUES('delete', ?, ?, ?, ?)").run(id, old.title, old.artist, old.lyrics);
			db.prepare('UPDATE songs SET title = ?, artist = ?, content = ?, lyrics = ?, needs_review = ?, modified = ? WHERE id = ?')
				.run(edit.title, edit.artist, edit.content, lyrics, edit.needsReview ? 1 : 0, at, id);
		} else {
			const taken = Math.max(FIRST_NEW - 1, ...entries.map((e) => e.id), Number((db.prepare('SELECT max(id) AS m FROM songs').get() as { m: number }).m));
			id = Math.max(FIRST_NEW, taken + 1);
			const category = (db.prepare("SELECT id FROM categories WHERE name = ?").get(process.env.SPEVNIK_CATEGORY ?? 'Duchovné') as { id: number } | undefined)?.id ?? null;
			db.prepare(`INSERT INTO songs (id, title, artist, category_id, owner_id, public, needs_review, created, modified, content, lyrics)
				VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)`).run(id, edit.title, edit.artist, category, user.id, edit.needsReview ? 1 : 0, at, at, edit.content, lyrics);
		}
		db.prepare('INSERT INTO songs_fts(rowid, title, artist, lyrics) VALUES (?, ?, ?, ?)').run(id, edit.title, edit.artist, lyrics);

		const entry: Entry = entries.find((e) => e.id === id) ?? { id };
		if (!entries.includes(entry)) {
			entries.push(entry);
			if (id >= FIRST_NEW) Object.assign(entry, { owner: user.username, create_date: at });
		}
		Object.assign(entry, { title: edit.title, artist: edit.artist, content: edit.content, fixed: !edit.needsReview, modified_date: at,
			source: `upravené v Partsheete: ${user.username}, ${at}` });
		writeOverlay(entries);
		db.exec('COMMIT');
	} catch (e) {
		if (db.isTransaction) db.exec('ROLLBACK');
		throw e;
	} finally {
		db.close();
	}
	return id;
}

export const ownerOf = (id: number) => one<{ owner_id: number | null }>('SELECT owner_id FROM songs WHERE id = ?', id)?.owner_id ?? null;

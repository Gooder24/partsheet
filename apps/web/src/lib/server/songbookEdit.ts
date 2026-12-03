import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { all, dbFile, one } from './db.ts';
import type { User } from './auth.ts';

// A songbook made or changed in Partsheet goes to two places, as a saved song does (edit.ts):
// data/local-songbooks.json, which scripts/sync-live.mjs lays over the old site's songbooks at every sync (an entry
// with the id of one of them replaces it), and the live database, so it shows at once. The old site does not learn
// about it. A removed songbook stays in the file with is_public 0, so the sync leaves it out and it can come back.
const localFile = path.join(path.dirname(dbFile), 'local-songbooks.json');
const FIRST_NEW = 1001;
const MAX_SONGS = 500;

// from: the places of the saved chapters an edited one holds (the editor sends them), for the songs it does not show
export type Chapter = { name: string; songs: number[]; from?: number[] };
export type SongbookEdit = { name: string; description: string; chapters: Chapter[] };
// a row as the old site's dump writes it, which scripts/sync-live.mjs reads
type Entry = { id: number; name: string; description: string; owner: number | null; is_public: number; group_id: number | null;
	create_date: string; modified_date: string; categories: string; songs: string; source?: string; removed?: string };

const now = () => new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Bratislava' });

/** Chapters to the old site's two columns: "1-Name,2-Other" and "1-52,1-60,2-7,". */
export function encode(chapters: Chapter[]) {
	return {
		categories: chapters.map((c, i) => `${i + 1}-${c.name}`).join(','),
		songs: chapters.flatMap((c, i) => c.songs.map((s) => `${i + 1}-${s},`)).join('')
	};
}

/** The old site's two columns back to chapters, empty ones kept; a song in a chapter the names do not list gets one. */
export function decode(categories: string, songs: string): Chapter[] {
	const chapters = new Map<number, Chapter>();
	for (const c of categories.split(',')) {
		const m = c.trim().match(/^(\d+)-(.*)$/);
		if (m) chapters.set(Number(m[1]), { name: m[2].trim(), songs: [] });
	}
	for (const p of songs.split(/[,;\s]+/)) {
		const m = p.match(/^(\d+)-(\d+)$/);
		if (!m) continue;
		const ch = Number(m[1]);
		if (!chapters.has(ch)) chapters.set(ch, { name: '', songs: [] });
		chapters.get(ch)!.songs.push(Number(m[2]));
	}
	const out = [...chapters.entries()].sort((a, b) => a[0] - b[0]).map(([, c]) => c);
	return out.length ? out : [{ name: '', songs: [] }];
}

export function cleanSongbook(form: FormData): SongbookEdit | string {
	const name = String(form.get('name') ?? '').trim();
	const description = String(form.get('description') ?? '').replace(/\s+/g, ' ').trim();
	if (!name) return 'Spevník potrebuje názov.';
	if (name.length > 120 || description.length > 500) return 'Toto je na spevník priveľa textu.';
	let raw: unknown;
	try {
		raw = JSON.parse(String(form.get('chapters') ?? '[]'));
	} catch {
		return 'Piesne spevníka neprišli celé, skús uložiť znova.';
	}
	if (!Array.isArray(raw)) return 'Piesne spevníka neprišli celé, skús uložiť znova.';
	const chapters: Chapter[] = raw.map((c) => ({
		// a comma would split the chapter in the old site's format
		name: String(c?.name ?? '').replace(/,/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120),
		songs: (Array.isArray(c?.songs) ? c.songs : []).map(Number).filter((n: number) => Number.isInteger(n) && n > 0),
		from: (Array.isArray(c?.from) ? c.from : []).map(Number).filter((n: number) => Number.isInteger(n) && n >= 0)
	}));
	if (!chapters.length) chapters.push({ name: '', songs: [] });
	if (chapters.reduce((n, c) => n + c.songs.length, 0) > MAX_SONGS) return `Spevník má najviac ${MAX_SONGS} piesní.`;
	// only songs the database has: an id from an old page is left out, not kept as a hole
	const known = inLibrary(chapters.flatMap((c) => c.songs));
	for (const c of chapters) c.songs = c.songs.filter((s) => known.has(s));
	return { name, description, chapters };
}

/** The ids among these that are songs in Partsheet. */
function inLibrary(ids: number[]) {
	const u = [...new Set(ids)];
	return new Set(u.length ? all<{ id: number }>(`SELECT id FROM songs WHERE id IN (${u.map(() => '?').join(',')})`, ...u).map((r) => r.id) : []);
}

function readLocal(): Entry[] {
	return fs.existsSync(localFile) ? JSON.parse(fs.readFileSync(localFile, 'utf8')) : [];
}
function writeLocal(entries: Entry[]) {
	const tmp = `${localFile}.${process.pid}.tmp`;
	fs.writeFileSync(tmp, JSON.stringify(entries, null, 2) + '\n');
	fs.renameSync(tmp, localFile);
}

/** A songbook as the editor starts from it, also one the site shows nowhere yet; null when there is none. */
export function songbookForEdit(id: number) {
	const b = one<{ id: number; name: string; description: string; categories: string; songs: string; owner_id: number | null }>(
		'SELECT id, name, description, categories, songs, owner_id FROM songbooks WHERE id = ? AND public = 1', id);
	if (!b) return null;
	// a songbook of the old site can hold songs of its other categories, which Partsheet does not have: the editor
	// shows only the ones it has, and saving keeps the others (saveSongbook)
	const whole = decode(b.categories, b.songs);
	const known = inLibrary(whole.flatMap((c) => c.songs));
	const chapters = whole.map((c, i) => ({ name: c.name, songs: c.songs.filter((s) => known.has(s)), from: [i], hidden: c.songs.filter((s) => !known.has(s)).length }));
	const hidden = new Set(whole.flatMap((c) => c.songs).filter((s) => !known.has(s))).size;
	return { id: b.id, ownerId: b.owner_id, hidden, edit: { name: b.name, description: b.description.replace(/\s+/g, ' ').trim(), chapters } };
}

/** Saves a songbook; without an id it is a new one owned by the user. Returns its id. */
export function saveSongbook(user: User, edit: SongbookEdit, id?: number): number {
	const at = now();
	if (id) {
		// the songs Partsheet does not have go with their chapter: to the edited chapter that holds it (from), or, when
		// the editor did not say, to the one with the same place, or the last
		const old = one<{ categories: string; songs: string }>('SELECT categories, songs FROM songbooks WHERE id = ?', id);
		if (old) {
			const before = decode(old.categories, old.songs);
			const known = inLibrary(before.flatMap((c) => c.songs));
			const chapters = edit.chapters.map((c) => ({ ...c, songs: [...c.songs] }));
			before.forEach((c, i) => {
				const to = chapters.find((x) => x.from?.includes(i)) ?? chapters[Math.min(i, chapters.length - 1)];
				to.songs.push(...c.songs.filter((s) => !known.has(s)));
			});
			edit = { ...edit, chapters };
		}
	}
	const { categories, songs } = encode(edit.chapters);
	const count = new Set(edit.chapters.flatMap((c) => c.songs)).size;
	const entries = readLocal();
	const db = new DatabaseSync(dbFile);
	try {
		db.exec('BEGIN IMMEDIATE');
		let entry: Entry;
		if (id) {
			const old = db.prepare('SELECT id, owner_id, group_id, created FROM songbooks WHERE id = ?').get(id) as { owner_id: number | null; group_id: number | null; created: string | null } | undefined;
			if (!old) throw new Error(`no songbook ${id}`);
			db.prepare('UPDATE songbooks SET name = ?, description = ?, categories = ?, songs = ?, song_count = ?, modified = ? WHERE id = ?')
				.run(edit.name, edit.description, categories, songs, count, at, id);
			entry = entries.find((e) => e.id === id) ?? { id, owner: old.owner_id, is_public: 1, group_id: old.group_id, create_date: old.created ?? at } as Entry;
		} else {
			const taken = Math.max(FIRST_NEW - 1, ...entries.map((e) => e.id), Number((db.prepare('SELECT max(id) AS m FROM songbooks').get() as { m: number | null }).m ?? 0));
			id = taken + 1;
			db.prepare(`INSERT INTO songbooks (id, name, description, owner_id, public, group_id, created, modified, categories, songs, song_count)
				VALUES (?, ?, ?, ?, 1, NULL, ?, ?, ?, ?, ?)`).run(id, edit.name, edit.description, user.id, at, at, categories, songs, count);
			entry = { id, owner: user.id, is_public: 1, group_id: null, create_date: at, source: `založené v Partsheete: ${user.username}, ${at}` } as Entry;
		}
		if (!entries.includes(entry)) entries.push(entry);
		Object.assign(entry, { name: edit.name, description: edit.description, is_public: 1, modified_date: at, categories, songs });
		delete entry.removed;
		writeLocal(entries);
		db.exec('COMMIT');
	} catch (e) {
		if (db.isTransaction) db.exec('ROLLBACK');
		throw e;
	} finally {
		db.close();
	}
	return id;
}

/** Takes a songbook off the site; its row stays in data/local-songbooks.json with is_public 0. */
export function removeSongbook(user: User, id: number) {
	const at = now();
	const entries = readLocal();
	const db = new DatabaseSync(dbFile);
	try {
		db.exec('BEGIN IMMEDIATE');
		const old = db.prepare('SELECT * FROM songbooks WHERE id = ?').get(id) as { name: string; description: string; owner_id: number | null; group_id: number | null;
			created: string | null; modified: string | null; categories: string; songs: string } | undefined;
		if (!old) throw new Error(`no songbook ${id}`);
		db.prepare('DELETE FROM songbooks WHERE id = ?').run(id);
		let entry = entries.find((e) => e.id === id);
		if (!entry) entries.push((entry = { id, name: old.name, description: old.description, owner: old.owner_id, is_public: 0, group_id: old.group_id,
			create_date: old.created ?? at, modified_date: old.modified ?? at, categories: old.categories, songs: old.songs }));
		Object.assign(entry, { is_public: 0, removed: `odstránené v Partsheete: ${user.username}, ${at}` });
		writeLocal(entries);
		db.exec('COMMIT');
	} catch (e) {
		if (db.isTransaction) db.exec('ROLLBACK');
		throw e;
	} finally {
		db.close();
	}
}

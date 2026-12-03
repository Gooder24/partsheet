import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, describe, expect, it } from 'vitest';

// the real schema with three songs and one songbook from the old site (id 5, Anna's)
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'partsheet-books-'));
const file = path.join(dir, 'test.sqlite');
const db = new DatabaseSync(file);
db.exec(fs.readFileSync(new URL('../../../../../scripts/schema.sql', import.meta.url), 'utf8'));
db.exec(`INSERT INTO users (id, username, name, password_hash, created) VALUES (2, 'anna', 'Anna', '', ''), (3, 'boris', 'Boris', '', '');
	INSERT INTO songs (id, title, owner_id, public, needs_review, created, modified, content, lyrics) VALUES
		(10, 'Prvá', 2, 1, 0, '', '', 'la', 'la'), (11, 'Druhá', 2, 1, 0, '', '', 'la', 'la'), (12, 'Tretia', 3, 1, 0, '', '', 'la', 'la');
	INSERT INTO songbooks (id, name, description, owner_id, public, created, modified, categories, songs)
		VALUES (5, 'Tábor', 'leto', 2, 1, '2026-06-01', '2026-06-01', '1-Ráno,2-Večer', '1-10,2-11,');`);
db.close();
process.env.PARTSHEET_DB = file;
const { cleanSongbook, decode, encode, removeSongbook, saveSongbook, songbookForEdit } = await import('./songbookEdit.ts');
const { songbook, songbooks } = await import('./manager.ts');
const local = () => JSON.parse(fs.readFileSync(path.join(dir, 'local-songbooks.json'), 'utf8'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const boris = { id: 3, username: 'boris', name: 'Boris', admin: false };
const form = (fields: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(fields)) f.set(k, v); return f; };

describe('songbook chapters in the old format', () => {
	it('go there and back, an empty chapter too', () => {
		const chapters = [{ name: 'Ráno', songs: [10, 12] }, { name: '', songs: [] }, { name: 'Večer', songs: [11, 10] }];
		const { categories, songs } = encode(chapters);
		expect(categories).toBe('1-Ráno,2-,3-Večer');
		expect(songs).toBe('1-10,1-12,3-11,3-10,');
		expect(decode(categories, songs)).toEqual(chapters);
	});
	it('reads a songbook made by hand without chapter names', () => {
		expect(decode('', '1-10,1-11,')).toEqual([{ name: '', songs: [10, 11] }]);
		expect(decode('', '')).toEqual([{ name: '', songs: [] }]);
	});
});

describe('a songbook from the form', () => {
	it('needs a name and keeps only songs the database has', () => {
		expect(cleanSongbook(form({ name: ' ', chapters: '[]' }))).toBe('Spevník potrebuje názov.');
		expect(cleanSongbook(form({ name: 'Polnočná', description: ' na\n Vianoce ', chapters: JSON.stringify([{ name: 'Úvod, vstup', songs: [12, 999, 'x', 10] }]) })))
			.toEqual({ name: 'Polnočná', description: 'na Vianoce', chapters: [{ name: 'Úvod vstup', songs: [12, 10], from: [] }] });
		expect(cleanSongbook(form({ name: 'X', chapters: '{' }))).toMatch(/neprišli celé/);
	});
});

describe('saving and removing a songbook', () => {
	it('makes a new one owned by whoever made it, on the site at once and in local-songbooks.json', () => {
		const id = saveSongbook(boris, { name: 'Polnočná', description: 'Vianoce', chapters: [{ name: '', songs: [12, 10] }] });
		expect(id).toBe(1001);
		const book = songbook(id, null);
		expect(book?.ownerId).toBe(3);
		expect(book?.chapters.flatMap((c) => c.songs.map((s) => s.title))).toEqual(['Tretia', 'Prvá']);
		expect(songbooks().find((b) => b.id === id)?.song_count).toBe(2);
		expect(local()).toEqual([expect.objectContaining({ id: 1001, name: 'Polnočná', owner: 3, is_public: 1, categories: '1-', songs: '1-12,1-10,' })]);
		expect(saveSongbook(boris, { name: 'Ďalší', description: '', chapters: [{ name: '', songs: [] }] })).toBe(1002);
	});
	it('changes a songbook of the old site, which the sync then takes from local-songbooks.json', () => {
		saveSongbook(boris, { name: 'Tábor 2026', description: 'leto', chapters: [{ name: 'Večer', songs: [11] }] }, 5);
		expect(songbookForEdit(5)?.edit).toEqual({ name: 'Tábor 2026', description: 'leto', chapters: [{ name: 'Večer', songs: [11], from: [0], hidden: 0 }] });
		expect(local().find((b: { id: number }) => b.id === 5)).toMatchObject({ owner: 2, name: 'Tábor 2026', create_date: '2026-06-01', songs: '1-11,' });
	});
	it('keeps the songs of other categories Partsheet does not have, and counts each song once', () => {
		new DatabaseSync(file).prepare("INSERT INTO songbooks (id, name, owner_id, public, categories, songs) VALUES (6, 'Zmes', 2, 1, '1-A,2-B', '1-10,1-52,2-11,2-53,')").run();
		expect(songbookForEdit(6)).toMatchObject({ hidden: 2, edit: { chapters: [{ name: 'A', songs: [10] }, { name: 'B', songs: [11] }] } });
		saveSongbook(boris, { name: 'Zmes', description: '', chapters: [{ name: 'Len jedna', songs: [12, 10, 12] }] }, 6);
		expect(local().find((b: { id: number }) => b.id === 6)).toMatchObject({ categories: '1-Len jedna', songs: '1-12,1-10,1-12,1-52,1-53,' });
		expect(songbookForEdit(6)).toMatchObject({ hidden: 2, edit: { chapters: [{ name: 'Len jedna', songs: [12, 10, 12] }] } });
		expect(songbooks().find((b) => b.id === 6)?.song_count).toBe(2);
	});
	it('sends the hidden songs with their chapter when chapters move or go', () => {
		new DatabaseSync(file).prepare("INSERT INTO songbooks (id, name, owner_id, public, categories, songs) VALUES (7, 'Tri', 2, 1, '1-A,2-B,3-C', '1-10,1-60,2-61,3-12,3-62,')").run();
		expect(songbookForEdit(7)?.edit.chapters.map((c) => c.hidden)).toEqual([1, 1, 1]);
		// C moved first; B (only a hidden song) removed into A, as the editor does
		saveSongbook(boris, { name: 'Tri', description: '', chapters: [{ name: 'C', songs: [12], from: [2] }, { name: 'A', songs: [10], from: [0, 1] }] }, 7);
		expect(local().find((b: { id: number }) => b.id === 7)).toMatchObject({ categories: '1-C,2-A', songs: '1-12,1-62,2-10,2-60,2-61,' });
	});
	it('takes one off the site and keeps it in the file with is_public 0', () => {
		removeSongbook(boris, 1001);
		expect(songbook(1001, null)).toBeNull();
		expect(songbookForEdit(1001)).toBeNull();
		expect(local().find((b: { id: number }) => b.id === 1001)).toMatchObject({ is_public: 0, name: 'Polnočná', removed: expect.stringContaining('boris') });
		// a new one never takes the id of a removed one
		expect(saveSongbook(boris, { name: 'Nový', description: '', chapters: [{ name: '', songs: [] }] })).toBe(1003);
	});
});

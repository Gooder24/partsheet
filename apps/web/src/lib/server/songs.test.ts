import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, describe, expect, it } from 'vitest';

// a database with the real schema: one public song, one on review, one private song of user 2
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'partsheet-songs-'));
const db = new DatabaseSync(path.join(dir, 'test.sqlite'));
db.exec(fs.readFileSync(new URL('../../../../../scripts/schema.sql', import.meta.url), 'utf8'));
db.exec(`INSERT INTO categories (id, name) VALUES (1, 'Duchovné');
	INSERT INTO users (id, username, name, password_hash, created) VALUES (2, 'anna', 'Anna', '', ''), (3, 'boris', 'Boris', '', '');
	INSERT INTO songs (id, title, category_id, owner_id, public, needs_review, created, modified, content, lyrics, views) VALUES
		(1, 'Verejná', 1, 3, 1, 0, '2026-11-01', '2026-11-01', 'la', 'la', 30),
		(2, 'Na kontrolu', 1, 3, 1, 1, '2026-11-01', '2026-11-01', 'la', 'la', 20),
		(3, 'Súkromná', 1, 2, 0, 0, '2026-11-01', '2026-11-01', 'la', 'la', 10);
	INSERT INTO songs (id, title, category_id, owner_id, public, dark, created, modified, content, lyrics, views) VALUES
		(4, 'Dark', 1, 3, 1, 1, '2026-11-01', '2026-11-01', '[C]la', 'la', 5),
		(5, 'S akordmi', 1, 3, 1, 0, '2026-11-01', '2026-11-01', '[G]la la', 'la la', 1);
	INSERT INTO songs_fts (rowid, title, artist, lyrics) SELECT id, title, artist, lyrics FROM songs;`);
db.close();
process.env.PARTSHEET_DB = path.join(dir, 'test.sqlite');
fs.writeFileSync(path.join(dir, 'song-notes.json'), JSON.stringify({ 1: { abc: 'X:1\nQ:1/4=144\nK:C\nC|', by: 'b', at: '', source: '' }, 3: { abc: 'X:1\nQ:60\nK:C\nC|', by: 'a', at: '', source: '' } }));
const { library, libraryOrder, offlineList, searchIndex, song, facets, seesPrivate } = await import('./songs.ts');
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const anna = { id: 2, admin: false };
const boris = { id: 3, admin: false };
const admin = { id: 9, admin: true };

describe('Viditeľnosť', () => {
	it('a private song is seen only by whoever added it and by an admin', () => {
		for (const [who, sees] of [[null, [1, 2, 5]], [boris, [1, 2, 4, 5]], [anna, [1, 2, 3, 4, 5]], [admin, [1, 2, 3, 4, 5]]] as const) {
			expect(library(who, '').songs.map((s) => s.id)).toEqual(sees);
			expect(libraryOrder(who).map((s) => s.id)).toEqual(sees);
			expect(searchIndex(who).songs.map((s) => s.id)).toEqual(sees);
			expect(offlineList(who).map(([id]) => id).sort()).toEqual([...sees].sort());
			expect(!!song(3, who)).toBe(sees.includes(3 as never));
		}
		expect(library(boris, 'la').total).toBe(4);
		// their lists are then not kept in the phone (hooks.server.ts)
		expect([null, boris, anna, admin].map(seesPrivate)).toEqual([false, true, true, true]);
	});

	it('Dvorište: a Dark song and the chords are for someone signed in', () => {
		expect(song(4, null)).toBeNull();
		expect(song(4, boris)).toMatchObject({ dark: true, content: '[C]la' });
		expect(song(5, null)?.content).toBe('la la');
		expect(song(5, boris)?.content).toBe('[G]la la');
	});

	it('a song on review is seen by everyone and says so', () => {
		expect(song(2, null)).toMatchObject({ public: true, needsReview: true });
	});

	it('sorts songs into tempo bands from the tempo of their notes, without leaking a private one', () => {
		expect(song(1, null)?.tempo).toBe(144);
		expect(library(null, '', { tag: '', difficulty: '', instrument: '', tempo: 'rychle' }).songs.map((s) => s.id)).toEqual([1]);
		expect(library(null, '', { tag: '', difficulty: '', instrument: '', tempo: 'pomale' }).total).toBe(0);
		expect(library(anna, '', { tag: '', difficulty: '', instrument: '', tempo: 'pomale' }).songs.map((s) => s.id)).toEqual([3]);
		expect(facets(null).tempos).toEqual([{ name: 'rychle', label: 'rýchle', range: 'od 130', n: 1 }]);
		expect(facets(anna).tempos.map((t) => t.name)).toEqual(['pomale', 'rychle']);
	});
});

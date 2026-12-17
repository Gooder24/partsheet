import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, describe, expect, it } from 'vitest';

// the real schema with a song from the old site (10) and one made in Partsheet (900005), both Anna's
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'partsheet-edit-'));
const file = path.join(dir, 'test.sqlite');
const db = new DatabaseSync(file);
db.exec(fs.readFileSync(new URL('../../../../../scripts/schema.sql', import.meta.url), 'utf8'));
db.exec(`INSERT INTO categories (id, name) VALUES (1, 'Duchovné');
	INSERT INTO users (id, username, name, password_hash, created) VALUES (2, 'anna', 'Anna', '', '');
	INSERT INTO tags (id, name) VALUES (1, 'overiť s nahrávkou');
	INSERT INTO songs (id, title, category_id, owner_id, public, needs_review, created, modified, content, lyrics) VALUES
		(10, 'Stará', 1, 2, 1, 0, '', '', 'la', 'la'), (900005, 'Búvaj', 1, 2, 0, 1, '', '', 'búvaj', 'búvaj');
	INSERT INTO song_tags (song_id, tag_id) VALUES (900005, 1);
	INSERT INTO songs_fts (rowid, title, artist, lyrics) VALUES (10, 'Stará', NULL, 'la'), (900005, 'Búvaj', NULL, 'búvaj');`);
db.close();
fs.writeFileSync(path.join(dir, 'local-songs.json'), JSON.stringify([{ id: 900005, owner: 'anna', title: 'Búvaj', content: 'búvaj' }]));
process.env.PARTSHEET_DB = file;
const { cleanEdit, deleteSong, ownSong, saveSong } = await import('./edit.ts');
const local = () => JSON.parse(fs.readFileSync(path.join(dir, 'local-songs.json'), 'utf8'));
const count = (sql: string) => {
	const d = new DatabaseSync(file);
	try {
		return (d.prepare(sql).get() as { n: number }).n;
	} finally {
		d.close();
	}
};
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const anna = { id: 2, username: 'anna', name: 'Anna', admin: false };

describe('deleting a song', () => {
	it('is only for songs made in Partsheet', () => {
		expect(ownSong(900005)).toBe(true);
		expect(ownSong(10)).toBe(false);
		expect(() => deleteSong(anna, 10)).toThrow();
		expect(count('SELECT count(*) AS n FROM songs WHERE id = 10')).toBe(1);
	});
	it('takes the song, its tags and its search entry away, and leaves only its id in local-songs.json', () => {
		deleteSong(anna, 900005);
		expect(count('SELECT count(*) AS n FROM songs WHERE id = 900005')).toBe(0);
		expect(count('SELECT count(*) AS n FROM song_tags WHERE song_id = 900005')).toBe(0);
		expect(count("SELECT count(*) AS n FROM songs_fts WHERE songs_fts MATCH 'búvaj'")).toBe(0);
		expect(local()).toMatchObject([{ id: 900005, deleted: true }]);
		expect(local()[0].content).toBeUndefined();
	});
	it('does not give its id to a new song', () => {
		const id = saveSong(anna, { title: 'Nová', artist: null, content: 'nová', needsReview: false, public: true, difficulty: null, instruments: [], tags: [], youtube: null, nsfw: false, capo: 0 });
		expect(id).toBe(900006);
	});
});

function formOf(fields: Record<string, string>) {
	const f = new FormData();
	for (const [k, v] of Object.entries(fields)) f.set(k, v);
	return f;
}

describe('cleanEdit links', () => {
	const base = { title: 'Otče náš', content: 'C\nOtče náš', visibility: 'public', capo: '0' };

	it('keeps non-YouTube http(s) links and YouTube clips from spevnik.mustangy.sk', () => {
		for (const url of [
			'http://www.mladeznickyspevnik.sk/song/show?songId=78',
			'https://kapucini.sk/media/hudba/kapucini/#1525168977123-c211c889-3bc9',
			'https://youtube.com/clip/UgkxdrlUa0DtL-zFrUmGrTKE3YyEJWtTp439?si=Zpi8KkKVPAV3KfNz',
			'https://youtu.be/jqXM6yYy2T0'
		]) {
			const res = cleanEdit(formOf({ ...base, youtube: url }));
			expect(typeof res).toBe('object');
			if (typeof res !== 'string') expect(res.youtube).toBe(url);
		}
	});

	it('adds https:// to a schemeless link and accepts empty', () => {
		const bare = cleanEdit(formOf({ ...base, youtube: 'youtube.com/watch?v=jqXM6yYy2T0' }));
		expect(typeof bare !== 'string' && bare.youtube).toBe('https://youtube.com/watch?v=jqXM6yYy2T0');
		const empty = cleanEdit(formOf({ ...base, youtube: '   ' }));
		expect(typeof empty !== 'string' && empty.youtube).toBeNull();
	});

	it('rejects non-http(s) schemes, bare words, spaces and overly long links', () => {
		for (const bad of ['javascript:alert(1)', 'ftp://example.com/a', 'nieco', 'https://example.com/a b', `https://example.com/${'a'.repeat(300)}`]) {
			const res = cleanEdit(formOf({ ...base, youtube: bad }));
			expect(typeof res).toBe('string');
		}
	});
});

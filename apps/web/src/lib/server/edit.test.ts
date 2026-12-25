import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { dbRows, skusobnaDb } from './skusobna.ts';

// the real schema with a song from the old site (10) and one made in Partsheet (900005), both Anna's
const { dir, file } = skusobnaDb(`INSERT INTO categories (id, name) VALUES (1, 'Duchovné');
	INSERT INTO users (id, username, name, password_hash, created) VALUES (2, 'anna', 'Anna', '', '');
	INSERT INTO tags (id, name) VALUES (1, 'overiť s nahrávkou');
	INSERT INTO songs (id, title, category_id, owner_id, public, needs_review, created, modified, content) VALUES
		(10, 'Stará', 1, 2, 1, 0, '', '', 'la'), (900005, 'Búvaj', 1, 2, 0, 1, '', '', 'búvaj');
	INSERT INTO song_tags (song_id, tag_id) VALUES (900005, 1);
	INSERT INTO songs_fts (rowid, title, artist, lyrics) VALUES (10, 'Stará', NULL, 'la'), (900005, 'Búvaj', NULL, 'búvaj');`);
fs.writeFileSync(path.join(dir, 'local-songs.json'), JSON.stringify([{ id: 900005, owner: 'anna', title: 'Búvaj', content: 'búvaj' }]));
const { cleanEdit, deleteSong, ownSong, saveSong } = await import('./edit.ts');
const local = () => JSON.parse(fs.readFileSync(path.join(dir, 'local-songs.json'), 'utf8'));
const count = (sql: string) => dbRows(file, sql)[0]!.n;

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

describe('checking a song without the editor', () => {
	it('ticks it and takes it back, and keeps every correction for the import to learn from', async () => {
		const { setChecked } = await import('./edit.ts');
		const review = () => dbRows(file, 'SELECT needs_review AS r FROM songs WHERE id = 10')[0]!.r;
		const lines = () => fs.readFileSync(path.join(dir, 'opravy.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
		setChecked(anna, 10, false);
		expect(review()).toBe(1);
		setChecked(anna, 10, true);
		expect(review()).toBe(0);
		const n = lines().length;
		setChecked(anna, 10, true);
		expect(lines().length).toBe(n);
		saveSong(anna, { title: 'Stará', artist: null, content: 'lala', needsReview: false, public: true, difficulty: null, instruments: [], tags: ['overiť s nahrávkou'], youtube: null, nsfw: false, capo: 0 }, 10);
		expect(lines().at(-1)).toMatchObject({ id: 10, user: 'anna', checked: true, before: { content: 'la' }, after: { content: 'lala' } });
		// a tag „overiť s nahrávkou“ on a song that is not „bez kontroly“ goes with the tick too
		setChecked(anna, 10, true);
		expect(count('SELECT count(*) AS n FROM song_tags WHERE song_id = 10')).toBe(0);
	});
});

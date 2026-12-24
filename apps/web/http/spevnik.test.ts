// What the phone keeps of the songbook, over HTTP: /offline.json (the version it has, and what changed) and /spevnik.json
// (the whole songs it asks for). Was lib/server/spevnik.test.ts. The phone's own rebuilding of the pages from this data
// (lib/spevnik.ts) is client code and stays a unit test.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { type App, send, startApp } from './harness.ts';

let app: App;
before(async () => {
	app = await startApp({
		sql: `INSERT INTO categories (id, name) VALUES (1, 'Duchovné');
		INSERT INTO users (id, username, name, password_hash, created, is_admin) VALUES (1, 'sef', 'Šéf', '', '', 1), (2, 'anna', 'Anna Malá', '', '', 0), (3, 'boris', 'Boris', '', '', 0);
		INSERT INTO tags (id, name) VALUES (1, 'omša');
		INSERT INTO songs (id, title, artist, category_id, owner_id, public, difficulty, created, modified, content, lyrics, views) VALUES
			(1, 'Prvá', 'Zbor', 1, 3, 1, 'easy', '2026-11-01', '2026-11-01', 'G   C\nSláva Bohu', 'Sláva Bohu', 30),
			(2, 'Druhá', NULL, 1, 2, 1, NULL, '2026-11-02', '2026-11-02', 'D   A\nPríď k nám', 'Príď k nám', 20),
			(3, 'Súkromná', NULL, 1, 2, 0, NULL, '2026-11-03', '2026-11-03', 'Em\nTajná', 'Tajná', 10);
		INSERT INTO song_tags VALUES (1, 1);
		INSERT INTO songbooks (id, name, description, owner_id, public, created, modified, categories, songs, song_count) VALUES
			(5, 'Tábor', ' v lete ', 2, 1, '2026-11-01', '2026-11-05', '1-Ráno,2-Večer', '1-2,1-1,2-3,', 3);
		INSERT INTO songs_fts (rowid, title, artist, lyrics) SELECT id, title, artist, lyrics FROM songs;`,
		json: { 'songbook-keys.json': { 5: { 1: 'A' } } }
	});
});
after(() => app.stop());

const offline = async (who?: 'anna' | 'boris' | 'sef', v = '') => {
	const res = await send(app, `/offline.json?v=${v}`, who ? { who } : {});
	assert.equal(res.status, 200);
	assert.equal(res.headers.get('cache-control'), 'private, no-store');
	return res.json() as Promise<any>;
};

describe('the version the phone has', () => {
	it('tells who is signed in: no one, a person who may not see a private song, one who may', async () => {
		assert.equal((await offline()).me, null);
		assert.equal((await offline('boris')).me.seesPrivate, false);
		assert.equal((await offline('anna')).me.seesPrivate, true);
	});
	it('is short while nothing changed', async () => {
		const first = await offline();
		const again = await offline(undefined, first.v);
		assert.deepEqual(again, { v: first.v, me: null });
	});
	it('changes with a key of the songbook, and names no song for it', async () => {
		const first = await offline();
		app.json('songbook-keys.json', { 5: { 1: 'H' } });
		const next = await offline(undefined, first.v);
		assert.notEqual(next.v, first.v);
		assert.deepEqual(next.songs, first.songs);
	});
	it('after an edit names only the changed song', async () => {
		const first = await offline();
		app.sql("UPDATE songs SET title = 'Druhá inak', modified = '2026-12-24' WHERE id = 2");
		const changed = await offline(undefined, first.v);
		const was = new Map<number, unknown>(first.songs.map(([id, v]: [number, unknown]) => [id, v]));
		const differ = changed.songs.filter(([id, v]: [number, unknown]) => was.get(id) !== v).map(([id]: [number]) => id);
		assert.deepEqual(differ, [2]);
	});
});

describe('the whole songs the phone asks for', () => {
	it('gives the songs asked for, never a private one to someone who may not see it', async () => {
		const res = await send(app, '/spevnik.json?id=1,2,3');
		assert.equal(res.headers.get('cache-control'), 'no-store');
		// the version goes along, so the phone sees when the songs are newer than its list
		assert.equal(res.headers.get('x-spevnik'), (await (await send(app, '/offline.json')).json() as { v: string }).v);
		const text = await res.text();
		assert.doesNotMatch(text, /Súkromná|Tajná/);
		// the phone's copy holds public songs only, for whoever signs in too
		const anna = await send(app, '/spevnik.json?id=1,2,3', { who: 'anna' });
		assert.doesNotMatch(await anna.text(), /Súkromná|Tajná/);
	});
	it('ignores ids that are not numbers, or not songs, and asks for at most 500', async () => {
		const bad = await (await send(app, '/spevnik.json?id=x,-4,0,99999')).json() as unknown[];
		assert.deepEqual(bad, []);
		const many = Array.from({ length: 600 }, (_, i) => i + 1).join(',');
		const res = await (await send(app, `/spevnik.json?id=${many}`)).json() as { id: number }[];
		assert.ok(res.length <= 3, 'only the three songs there are');
		assert.equal(new Set(res.map((x) => x.id)).size, res.length);
	});
});

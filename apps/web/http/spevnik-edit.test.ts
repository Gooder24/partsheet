// Was lib/server/songbookEdit.test.ts and songbookKeys.test.ts: making, changing and removing a songbook, its chapters and
// its keys, over HTTP. local-songbooks.json and songbook-keys.json are read beside the database.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { type App, action, pageData, send, startApp } from './harness.ts';

let app: App;
before(async () => {
	app = await startApp({
		sql: `INSERT INTO categories (id, name) VALUES (1, 'Duchovné');
		INSERT INTO users (id, username, name, password_hash, created) VALUES (2, 'anna', 'Anna', '', ''), (3, 'boris', 'Boris', '', '');
		INSERT INTO songs (id, title, category_id, owner_id, public, needs_review, created, modified, content, lyrics) VALUES
			(10, 'Prvá', 1, 2, 1, 0, '', '', 'G C\nla', 'la'), (11, 'Druhá', 1, 2, 1, 0, '', '', 'D A\nla', 'la'), (12, 'Tretia', 1, 3, 1, 0, '', '', 'la', 'la');
		INSERT INTO songbooks (id, name, description, owner_id, public, created, modified, categories, songs) VALUES
			(5, 'Tábor', 'leto', 2, 1, '2026-06-01', '2026-06-01', '1-Ráno,2-Večer', '1-10,2-11,');
		INSERT INTO songbooks (id, name, owner_id, public, categories, songs) VALUES (6, 'Zmes', 2, 1, '1-A,2-B', '1-10,1-52,2-11,2-53,');
		INSERT INTO songbooks (id, name, owner_id, public, categories, songs) VALUES (7, 'Tri', 2, 1, '1-A,2-B,3-C', '1-10,1-60,2-61,3-12,3-62,');
		INSERT INTO songs_fts (rowid, title, artist, lyrics) SELECT id, title, artist, lyrics FROM songs;`
	});
});
after(() => app.stop());

const local = () => app.readJson<any[]>('local-songbooks.json') ?? [];
const entry = (id: number) => local().find((b) => b.id === id);
const NO_PLACE = JSON.stringify({ spolocenstvo: null, miesto: null });
/** The editor's fields; an old songbook without a community keeps it (spolocenstvo null). */
const form = (fields: Record<string, string>) => ({ name: 'X', description: '', chapters: '[]', kam: NO_PLACE, ...fields });
const chapters = (c: unknown) => JSON.stringify(c);

describe('a songbook from the form', () => {
	it('needs a name, and says why the chapters did not come whole', async () => {
		const a = await action(app, '/manager/novy', form({ name: ' ' }), 'boris');
		assert.equal(a.status, 400);
		assert.deepEqual(a.data, { error: 'Spevník potrebuje názov.' });
		const b = await action(app, '/manager/novy', form({ chapters: '{' }), 'boris');
		assert.match(b.data.error, /neprišli celé/);
	});
	it('takes the chapters as JavaScript reads JSON: half of an emoji, a number too large', async () => {
		const a = await action(app, '/manager/novy', { name: 'X', description: '', chapters: '[{"name":"a\\ud83d","songs":[10,1e999]}]' }, 'boris');
		assert.match(a.data.error, /Vyber spoločenstvo/);
	});
	it('a new one needs a community', async () => {
		const a = await action(app, '/manager/novy', { name: 'X', description: '', chapters: '[]' }, 'boris');
		assert.match(a.data.error, /Vyber spoločenstvo/);
	});
});

describe('making and changing a songbook', () => {
	it('makes a new one owned by whoever made it, with its chapters cleaned, and writes it to local-songbooks.json', async () => {
		const res = await action(app, '/manager/novy', form({
			name: 'Polnočná', description: ' na\n Vianoce ', kam: JSON.stringify({ spolocenstvo: { meno: 'Zbor  Skúška' }, miesto: null }),
			chapters: chapters([{ name: 'Úvod, vstup', songs: [12, 999, 'x', 10] }])
		}), 'boris');
		assert.equal(res.location, '/manager/1001');
		const data = await pageData(app, '/manager/1001/upravit', 'boris');
		assert.equal(data.id, 1001);
		assert.equal(data.book.description, 'na Vianoce');
		assert.deepEqual(data.book.chapters.map((c: { name: string; songs: number[] }) => [c.name, c.songs]), [['Úvod vstup', [12, 10]]]);
		assert.equal(entry(1001).owner, 3);
		assert.equal(entry(1001).is_public, 1);
		assert.equal(entry(1001).categories, '1-Úvod vstup');
		assert.equal(entry(1001).songs, '1-12,1-10,');
	});

	it('changes a songbook of the old site, which the sync then takes from local-songbooks.json', async () => {
		const res = await action(app, '/manager/5/upravit', form({ name: 'Tábor 2026', description: 'leto', chapters: chapters([{ name: 'Večer', songs: [11] }]) }), 'anna', 'ulozit');
		assert.equal(res.location, '/manager/5');
		assert.equal(entry(5).owner, 2);
		assert.equal(entry(5).name, 'Tábor 2026');
		assert.equal(entry(5).create_date, '2026-06-01');
		assert.equal(entry(5).songs, '1-11,');
	});

	it('keeps the songs of other categories Partsheet does not have, and counts each song once', async () => {
		const page = await pageData(app, '/manager/6/upravit', 'anna');
		assert.equal(page.hidden, 2);
		assert.deepEqual(page.book.chapters.map((c: { name: string; songs: number[] }) => [c.name, c.songs]), [['A', [10]], ['B', [11]]]);
		const res = await action(app, '/manager/6/upravit', form({ name: 'Zmes', chapters: chapters([{ name: 'Len jedna', songs: [12, 10, 12], from: [] }]) }), 'anna', 'ulozit');
		assert.equal(res.type, 'redirect');
		assert.equal(entry(6).categories, '1-Len jedna');
		assert.equal(entry(6).songs, '1-12,1-10,1-12,1-52,1-53,');
		const after = await pageData(app, '/manager/6/upravit', 'anna');
		assert.equal(after.hidden, 2);
		assert.deepEqual(after.book.chapters.map((c: { songs: number[] }) => c.songs), [[12, 10, 12]]);
	});

	it('sends the hidden songs with their chapter when chapters move or go', async () => {
		const page = await pageData(app, '/manager/7/upravit', 'anna');
		assert.deepEqual(page.book.chapters.map((c: { hidden: number }) => c.hidden), [1, 1, 1]);
		// C moved first; B (only a hidden song) removed into A, as the editor does
		await action(app, '/manager/7/upravit', form({ name: 'Tri', chapters: chapters([{ name: 'C', songs: [12], from: [2] }, { name: 'A', songs: [10], from: [0, 1] }]) }), 'anna', 'ulozit');
		assert.equal(entry(7).categories, '1-C,2-A');
		assert.equal(entry(7).songs, '1-12,1-62,2-10,2-60,2-61,');
	});

	it('takes one off the site and keeps it in the file with is_public 0; a new one never takes the id of a removed one', async () => {
		const res = await action(app, '/manager/1001/upravit', {}, 'boris', 'odstranit');
		assert.equal(res.location, '/manager');
		assert.equal((await send(app, '/manager/1001', { who: 'boris' })).status, 404);
		assert.equal(entry(1001).is_public, 0);
		assert.match(entry(1001).removed, /boris/);
		const next = await action(app, '/manager/novy', form({ name: 'Nový', kam: JSON.stringify({ spolocenstvo: 1, miesto: null }), chapters: chapters([{ name: '', songs: [] }]) }), 'boris');
		assert.equal(next.location, '/manager/1002');
	});
});

describe('songbook keys', () => {
	it('a key per song and songbook, given by whoever runs the songbook', async () => {
		// Anna runs songbook 5, which has song 11 ("D A" as written): as it is, the key is D; two steps up, E
		const res = await action(app, '/chords/song/11', { spevnik: '5', steps: '0' }, 'anna', 'tonina');
		assert.equal(res.status, 200);
		assert.equal(res.data.key, 'D');
		assert.equal(app.readJson('songbook-keys.json')?.['5']?.['11'], 'D');
		const next = await action(app, '/chords/song/11', { spevnik: '5', steps: '2' }, 'anna', 'tonina');
		assert.equal(next.data.key, 'E');
		assert.equal(app.readJson('songbook-keys.json')?.['5']?.['11'], 'E');
	});
	it('only whoever runs the songbook keys it, and only a song in it', async () => {
		const stranger = await action(app, '/chords/song/11', { spevnik: '5', steps: '0' }, 'boris', 'tonina');
		assert.equal(stranger.status, 403);
		assert.deepEqual(stranger.data, { error: 'Tóniny ukladá ten, kto spevník spravuje.' });
		const outside = await action(app, '/chords/song/12', { spevnik: '5', steps: '0' }, 'anna', 'tonina');
		assert.equal(outside.status, 404);
		assert.deepEqual(outside.data, { error: 'Táto pieseň v tom spevníku nie je.' });
	});
});

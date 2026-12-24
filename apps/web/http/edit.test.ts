// Was lib/server/edit.test.ts: deleting a song made in Partsheet, the links a song may have, and a new song's id, over HTTP.
// The local-songs.json file (what the weekly sync reads) is looked at beside the database.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { type App, action, startApp } from './harness.ts';

let app: App;
before(async () => {
	app = await startApp({
		sql: `INSERT INTO categories (id, name) VALUES (1, 'Duchovné');
		INSERT INTO users (id, username, name, password_hash, created) VALUES (2, 'anna', 'Anna', '', '');
		INSERT INTO tags (id, name) VALUES (1, 'overiť s nahrávkou');
		INSERT INTO songs (id, title, category_id, owner_id, public, needs_review, created, modified, content, lyrics) VALUES
			(10, 'Stará', 1, 2, 1, 0, '', '', 'la', 'la'), (900005, 'Búvaj', 1, 2, 0, 1, '', '', 'búvaj', 'búvaj');
		INSERT INTO song_tags (song_id, tag_id) VALUES (900005, 1);
		INSERT INTO songs_fts (rowid, title, artist, lyrics) VALUES (10, 'Stará', NULL, 'la'), (900005, 'Búvaj', NULL, 'búvaj');`,
		json: { 'local-songs.json': [{ id: 900005, owner: 'anna', title: 'Búvaj', content: 'búvaj' }] }
	});
});
after(() => app.stop());

const local = () => app.readJson<any[]>('local-songs.json');
const count = (sql: string) => (app.sql<{ n: number }>(sql)[0]).n;
const fields = (over: Record<string, string> = {}) => ({ title: 'Otče náš', content: 'C\nOtče náš', visibility: 'public', capo: '0', ...over });
const del = (id: number) => action(app, `/chords/song/${id}/upravit`, { vymazat: 'on' }, 'anna');

describe('deleting a song', () => {
	it('is only for songs made in Partsheet; the old site\'s song stays', async () => {
		const a = await del(10);
		assert.equal(a.type, 'failure');
		assert.equal(a.status, 400);
		assert.deepEqual(a.data, { error: 'Pieseň zo spevnik.mustangy.sk sa tu vymazať nedá.' });
		assert.equal(count('SELECT count(*) AS n FROM songs WHERE id = 10'), 1);
	});
	it('a signed-out visitor does not even see a private song, so cannot delete it', async () => {
		const res = await action(app, '/chords/song/900005/upravit', { vymazat: 'on' });
		assert.equal(res.status, 404);
		assert.equal(count('SELECT count(*) AS n FROM songs WHERE id = 900005'), 1);
	});
	it('takes the song, its tags and its search entry away, and leaves only its id in local-songs.json', async () => {
		const a = await action(app, '/chords/song/900005/upravit', { vymazat: 'on' }, 'anna');
		assert.equal(a.type, 'redirect');
		assert.equal(a.location, '/chords');
		assert.equal(count('SELECT count(*) AS n FROM songs WHERE id = 900005'), 0);
		assert.equal(count('SELECT count(*) AS n FROM song_tags WHERE song_id = 900005'), 0);
		assert.equal(count("SELECT count(*) AS n FROM songs_fts WHERE songs_fts MATCH 'búvaj'"), 0);
		assert.equal(local()?.[0].deleted, true);
		assert.equal(local()?.[0].content, undefined);
	});
});

describe('saving a new song', () => {
	it('gets the next id, and no id of a deleted one is given again', async () => {
		const a = await action(app, '/chords/nova', fields({ title: 'Nová', content: 'nová' }), 'anna');
		assert.equal(a.type, 'redirect');
		assert.equal(a.location, '/chords/song/900006');
		const b = await action(app, '/chords/nova', fields({ title: 'Ďalšia', content: 'ďalšia' }), 'anna');
		assert.equal(b.location, '/chords/song/900007');
	});
	it('a song without a title or text says what is missing', async () => {
		const a = await action(app, '/chords/nova', fields({ title: ' ' }), 'anna');
		assert.equal(a.status, 400);
		assert.deepEqual(a.data, { error: 'Pieseň potrebuje názov.' });
		const b = await action(app, '/chords/nova', fields({ content: '  ' }), 'anna');
		assert.deepEqual(b.data, { error: 'Pieseň potrebuje text.' });
	});
});

describe('the links a song may have', () => {
	const saved = (id: number) => app.sql<{ youtube: string | null }>('SELECT youtube FROM songs WHERE id = ?', id)[0].youtube;
	const linkOk = [
		'http://www.mladeznickyspevnik.sk/song/show?songId=78',
		'https://kapucini.sk/media/hudba/kapucini/#1525168977123-c211c889-3bc9',
		'https://youtube.com/clip/UgkxdrlUa0DtL-zFrUmGrTKE3YyEJWtTp439?si=Zpi8KkKVPAV3KfNz',
		'https://youtu.be/jqXM6yYy2T0'
	];
	for (const url of linkOk) {
		it(`keeps ${url.slice(0, 40)}`, async () => {
			const res = await action(app, '/chords/song/10/upravit', fields({ youtube: url }), 'anna');
			assert.equal(res.type, 'redirect');
			assert.equal(saved(10), url);
		});
	}
	it('adds https:// to a schemeless link and saves an empty one as none', async () => {
		await action(app, '/chords/song/10/upravit', fields({ youtube: 'youtube.com/watch?v=jqXM6yYy2T0' }), 'anna');
		assert.equal(saved(10), 'https://youtube.com/watch?v=jqXM6yYy2T0');
		await action(app, '/chords/song/10/upravit', fields({ youtube: '   ' }), 'anna');
		assert.equal(saved(10), null);
	});
	it('refuses other schemes, bare words, spaces and overly long links, and keeps the song as it was', async () => {
		const before = saved(10);
		for (const bad of ['javascript:alert(1)', 'ftp://example.com/a', 'nieco', 'https://example.com/a b', `https://example.com/${'a'.repeat(300)}`]) {
			const res = await action(app, '/chords/song/10/upravit', fields({ youtube: bad }), 'anna');
			assert.equal(res.status, 400, bad);
			assert.deepEqual(res.data, { error: 'Odkaz nevyzerá ako platná webová adresa.' });
		}
		assert.equal(saved(10), before);
	});
});

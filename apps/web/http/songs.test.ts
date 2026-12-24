// Was lib/server/songs.test.ts: who sees which song, the library's lists and its tempo bands, over HTTP.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { type App, pageData, send, startApp, type Who } from './harness.ts';

let app: App;
before(async () => {
	app = await startApp({
		sql: `INSERT INTO categories (id, name) VALUES (1, 'Duchovné');
		INSERT INTO users (id, username, name, password_hash, created, is_admin) VALUES (1, 'sef', 'Šéf', '', '', 1), (2, 'anna', 'Anna', '', '', 0), (3, 'boris', 'Boris', '', '', 0);
		INSERT INTO songs (id, title, category_id, owner_id, public, needs_review, created, modified, content, lyrics, views) VALUES
			(1, 'Verejná', 1, 3, 1, 0, '2026-11-01', '2026-11-01', 'la', 'la', 30),
			(2, 'Na kontrolu', 1, 3, 1, 1, '2026-11-01', '2026-11-01', 'la', 'la', 20),
			(3, 'Súkromná', 1, 2, 0, 0, '2026-11-01', '2026-11-01', 'la', 'la', 10);
		INSERT INTO songs_fts (rowid, title, artist, lyrics) SELECT id, title, artist, lyrics FROM songs;`,
		json: {
			'song-notes.json': {
				1: { abc: 'X:1\nQ:1/4=144\nK:C\nC|', by: 'b', at: '', source: '' },
				3: { abc: 'X:1\nQ:60\nK:C\nC|', by: 'a', at: '', source: '' }
			}
		}
	});
});
after(() => app.stop());

const library = async (who: Who | null, q = '', extra = '') => {
	const res = await send(app, `/library.json?q=${q}${extra}`, who ? { who } : {});
	assert.equal(res.status, 200);
	return res.json() as Promise<any>;
};
const ids = (list: { id: number }[]) => list.map((s) => s.id);

describe('who sees a song', () => {
	const cases: [Who | null, number[]][] = [[null, [1, 2]], ['boris', [1, 2]], ['anna', [1, 2, 3]], ['sef', [1, 2, 3]]];
	for (const [who, sees] of cases) {
		it(`${who ?? 'signed out'} gets the library, the search index and the song pages that they see`, async () => {
			assert.deepEqual(ids((await library(who)).songs), sees);
			const search = await send(app, '/search.json', who ? { who } : {});
			assert.deepEqual(ids((await search.json() as { songs: { id: number }[] }).songs), sees);
			for (const id of [1, 2, 3]) {
				const page = await send(app, `/chords/song/${id}`, who ? { who } : {});
				assert.equal(page.status, sees.includes(id) ? 200 : 404, `song ${id}`);
			}
		});
	}

	it('the library for boris searches the lyrics and finds two', async () => {
		assert.equal((await library('boris', 'la')).total, 2);
	});

	it('a list with a private song is kept only by whoever sees it (the header says so)', async () => {
		for (const [who, header] of [[null, null], ['boris', null], ['anna', '1'], ['sef', '1']] as const) {
			const res = await send(app, '/library.json', who ? { who } : {});
			assert.equal(res.headers.get('x-partsheet-private'), header, `${who}`);
		}
	});

	it('a song on review is seen by everyone and says so', async () => {
		const s = (await pageData(app, '/chords/song/2')).song;
		assert.equal(s.public, true);
		assert.equal(s.needsReview, true);
	});
});

describe('tempo bands from the notes', () => {
	it('a song gets the tempo of its notes', async () => {
		assert.equal((await pageData(app, '/chords/song/1')).song.tempo, 144);
	});
	it('filters by band; a private song only for whoever sees it', async () => {
		assert.deepEqual(ids((await library(null, '', '&tempo=rychle')).songs), [1]);
		assert.equal((await library(null, '', '&tempo=pomale')).total, 0);
		assert.deepEqual(ids((await library('anna', '', '&tempo=pomale')).songs), [3]);
	});
	it('offers only the bands that have songs, to whoever sees them', async () => {
		assert.deepEqual((await library(null)).facets.tempos, [{ name: 'rychle', label: 'rýchle', range: 'od 130', n: 1 }]);
		assert.deepEqual((await library('anna')).facets.tempos.map((t: { name: string }) => t.name), ['pomale', 'rychle']);
	});
});

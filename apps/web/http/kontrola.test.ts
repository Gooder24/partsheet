// Was lib/server/kontrola.test.ts: the check queue, the next song, the video and the check itself, over HTTP.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { type App, action, pageData, send, startApp } from './harness.ts';

let app: App;
const song = (id: number, title: string, owner: number, youtube: string | null, pub = 0) =>
	`INSERT INTO songs (id, title, artist, category_id, owner_id, public, needs_review, youtube, created, modified, content, lyrics, views)
	 VALUES (${id}, '${title}', 'Miro Jaroš', 1, ${owner}, ${pub}, 1, ${youtube ? `'${youtube}'` : 'NULL'}, '', '', 'la', 'la', 0);`;
before(async () => {
	app = await startApp({
		sql: `INSERT INTO categories (id, name) VALUES (1, 'Duchovné');
		INSERT INTO users (id, username, name, password_hash, created, is_admin) VALUES (1, 'sef', 'Šéf', '', '', 1), (2, 'anna', 'Anna', '', '', 0), (3, 'boris', 'Boris', '', '', 0);
		INSERT INTO tags (id, name) VALUES (1, 'overiť s nahrávkou'), (2, 'detská');
		${song(10, 'Tráva', 2, 'https://www.youtube.com/watch?v=aaaaaaaaaaa')}
		${song(11, 'Afrika', 2, 'https://youtu.be/bbbbbbbbbbb')}
		${song(12, 'Hora', 2, null)}
		${song(13, 'Bez teba', 3, 'https://youtu.be/ccccccccccc')}
		${song(14, 'Čierny dážď', 2, 'https://youtu.be/ddddddddddd')}
		${song(15, 'Dobrá novina', 2, 'https://youtu.be/eeeeeeeeeee', 1)}
		${song(16, 'Ej, slama', 2, null, 1)}
		INSERT INTO song_tags (song_id, tag_id) VALUES (10, 1), (11, 1), (12, 1), (13, 1), (14, 2);
		INSERT INTO songs_fts (rowid, title, artist, lyrics) SELECT id, title, artist, lyrics FROM songs;`
	});
});
after(() => app.stop());

const checkPage = (id: number, who: 'anna' | 'boris' | 'sef') => pageData(app, `/chords/song/${id}/kontrola`, who);
const form = (title: string, overene: boolean, extra: Record<string, string> = {}) => ({
	title, content: 'la', visibility: 'review', capo: '0', tags: 'detská', ...(overene ? { overene: 'on' } : {}), ...extra
});

describe('the check queue', () => {
	it('is the songs with a video that the user may edit, by title; an admin gets more', async () => {
		assert.equal((await checkPage(11, 'anna')).of, 3);
		assert.equal((await checkPage(11, 'sef')).of, 4);
		assert.equal((await checkPage(13, 'boris')).of, 1);
	});
	it('the link opens the first one, and says nothing when no song is left', async () => {
		const res = await send(app, '/kontrola', { who: 'anna' });
		assert.equal(res.status, 303);
		assert.equal(res.headers.get('location'), '/chords/song/11/kontrola');
		assert.equal((await send(app, '/kontrola', { who: 'cyril' as never })).status, 303);
	});
	it('a signed-out visitor is sent to sign in', async () => {
		const res = await send(app, '/kontrola');
		assert.equal(res.status, 303);
		assert.equal(res.headers.get('location'), '/prihlasenie?spat=%2Fkontrola');
	});
});

describe('the song in the queue', () => {
	it('a song with the check tag waits, and so does a public one not finished; a private one without the tag does not', async () => {
		assert.equal((await checkPage(11, 'anna')).waiting, true);
		assert.equal((await checkPage(15, 'anna')).waiting, true);
		assert.equal((await checkPage(14, 'anna')).waiting, false);
	});
	it('reads the video id from each kind of link', async () => {
		assert.equal((await checkPage(11, 'anna')).video, 'bbbbbbbbbbb');
		assert.equal((await checkPage(10, 'anna')).video, 'aaaaaaaaaaa');
		assert.equal((await checkPage(12, 'anna')).video, null);
	});
	it('a stranger cannot check it, and a signed-out visitor is sent to sign in', async () => {
		const res = await send(app, '/chords/song/15/kontrola', { who: 'boris' });
		assert.equal(res.status, 403);
		const out = await send(app, '/chords/song/15/kontrola');
		assert.equal(out.status, 303);
		assert.match(out.headers.get('location') ?? '', /^\/prihlasenie\?spat=/);
	});
});

describe('checking a song', () => {
	it('Overené drops the check tag, makes the song seen by all, and goes on to the next one in the queue', async () => {
		const a = await action(app, '/chords/song/11/kontrola', form('Afrika', true, { tags: 'detská' }), 'anna');
		assert.equal(a.type, 'redirect');
		assert.equal(a.location, '/chords/song/15/kontrola');
		assert.deepEqual(app.sql('SELECT needs_review, public FROM songs WHERE id = 11'), [{ needs_review: 0, public: 1 }]);
		assert.deepEqual(app.sql("SELECT tag_id FROM song_tags WHERE song_id = 11 AND tag_id = 1"), []);
	});
	it('the last one goes back to the first; from a song outside the queue it goes to the first', async () => {
		// 11 is checked by now, so the queue is 15 and 10
		const last = await action(app, '/chords/song/10/kontrola', form('Tráva', true), 'anna');
		assert.equal(last.location, '/chords/song/15/kontrola');
		const outside = await action(app, '/chords/song/14/kontrola', form('Čierny dážď', true), 'anna');
		assert.equal(outside.location, '/chords/song/15/kontrola');
	});
	it('when nothing is left, it says so by going to the queue page', async () => {
		const res = await action(app, '/chords/song/13/kontrola', form('Bez teba', true), 'boris');
		assert.equal(res.location, '/kontrola');
	});
	it('Uložiť stays on the song', async () => {
		const res = await action(app, '/chords/song/12/kontrola', form('Hora', false), 'anna');
		assert.equal(res.location, '/chords/song/12/kontrola');
	});
	it('a song without a title is refused and the answer says why', async () => {
		const res = await action(app, '/chords/song/12/kontrola', form('', false), 'anna');
		assert.equal(res.type, 'failure');
		assert.equal(res.status, 400);
		assert.deepEqual(res.data, { error: 'Pieseň potrebuje názov.' });
	});
	it('a signed-out post is sent to sign in', async () => {
		const res = await action(app, '/chords/song/12/kontrola', form('Hora', true));
		assert.equal(res.type, 'redirect');
		assert.match(res.location ?? '', /^\/prihlasenie/);
	});
});

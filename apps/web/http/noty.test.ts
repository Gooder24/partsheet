// Was lib/server/songNotes.test.ts: a song's ABC tune kept in song-notes.json, its checks and its removal, over HTTP.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { type App, action, pageData, startApp } from './harness.ts';

const TUNE = 'X:1\nT:Ladce misie\nM:4/4\nL:1/8\nK:Dm\n"Dm"D2 F2 A4 |]';
let app: App;
before(async () => {
	app = await startApp({
		sql: `INSERT INTO categories (id, name) VALUES (1, 'Duchovné');
		INSERT INTO users (id, username, name, password_hash, created) VALUES (10, 'x', 'X', '', ''), (11, 'cudzí', 'Cudzí', '', '');
		INSERT INTO user_settings (user_id, instruments) VALUES (10, 'Guitar,Violin');
		INSERT INTO songs (id, title, category_id, owner_id, public, needs_review, created, modified, content, lyrics) VALUES
			(900006, 'Noty', 1, 10, 1, 0, '', '', 'la', 'la');`
	});
});
after(() => app.stop());

const notes = () => app.readJson<Record<string, { abc: string; source: string; by: string }>>('song-notes.json') ?? {};
const save = (abc: string, who: 'x' | 'cudzí' = 'x') => action(app, '/chords/song/900006/noty', { abc }, who, 'ulozit');

describe('the notes of a song', () => {
	it('keep one ABC tune per song in song-notes.json, and show it on the notes page', async () => {
		assert.equal((await pageData(app, '/chords/song/900006/noty', 'x')).notes, null);
		const res = await save(TUNE + '\n');
		assert.equal(res.location, '/notes/song/900006');
		const page = await pageData(app, '/chords/song/900006/noty', 'x');
		assert.deepEqual(page.notes.abc, TUNE + '\n');
		assert.equal(page.notes.by, 'X');
		assert.equal(page.notes.source, 'Napísané v editore');
		assert.deepEqual(Object.keys(notes()), ['900006']);
	});

	it('takes the tune away when it is deleted', async () => {
		const res = await action(app, '/chords/song/900006/noty', {}, 'x', 'zmazat');
		assert.equal(res.location, '/notes/song/900006');
		assert.equal((await pageData(app, '/chords/song/900006/noty', 'x')).notes, null);
		assert.deepEqual(Object.keys(notes()), []);
	});

	it('takes only a tune with a key and notes, with the line endings and blank lines cleaned', async () => {
		await save(TUNE.replace(/\n/g, '\r\n') + '   \n\n');
		assert.equal(notes()['900006'].abc, TUNE + '\n');
		for (const bad of ['X:1\nT:t\n"Dm"z8 |', 'X:1\nK:Dm\n"Dm"z8 |', '']) {
			const res = await save(bad);
			assert.equal(res.status, 400, JSON.stringify(bad));
			assert.match(res.data.error, /aspoň jednu notu a v zápise ABC riadok K:/);
		}
		assert.equal(notes()['900006'].abc, TUNE + '\n', 'a refused tune leaves the one there');
	});

	it('a signed-out visitor is sent to sign in, and a stranger may not change them', async () => {
		const out = await action(app, '/chords/song/900006/noty', { abc: TUNE }, undefined, 'ulozit');
		assert.equal(out.type, 'redirect');
		assert.match(out.location ?? '', /^\/prihlasenie/);
		const stranger = await pageData(app, '/chords/song/900006/noty', 'cudzí');
		assert.equal(stranger.nodes.at(-1).type, 'error');
		assert.equal(stranger.nodes.at(-1).error.status, 403);
	});
});

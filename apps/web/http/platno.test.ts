// The plátno (the screen that projects a songbook) over HTTP: its code, its live state, the controller's moves, its
// background files and the files it sends. Was part of lib/server/spolocenstva.test.ts (the projector of a place) and
// lib/server/premietanie.ts, which those tests reached through their functions.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { type App, action, pageData, send, startApp } from './harness.ts';

let app: App;
let kod = '';
before(async () => {
	app = await startApp({
		sql: `INSERT INTO categories (id, name) VALUES (1, 'Duchovné');
		INSERT INTO users (id, username, name, password_hash, created, is_admin) VALUES (1, 'sef', 'Šéf', '', '', 1), (2, 'anna', 'Anna', '', '', 0), (3, 'boris', 'Boris', '', '', 0);
		INSERT INTO songs (id, title, artist, category_id, owner_id, public, needs_review, created, modified, content, lyrics) VALUES
			(10, 'Prvá', NULL, 1, 2, 1, 0, '', '', 'G   C\nSláva Bohu', 'Sláva Bohu'), (12, 'Tretia', NULL, 1, 3, 1, 0, '', '', 'C\nTretia', 'Tretia');
		INSERT INTO songs_fts (rowid, title, artist, lyrics) SELECT id, title, artist, lyrics FROM songs;`
	});
	kod = (await (await send(app, '/platno', { method: 'POST', json: {} })).json() as { kod: string }).kod;
});
after(() => app.stop());

const state = async (k = kod) => (await send(app, `/platno/${k}/stav?raz`)).json() as Promise<any>;
const op = (body: unknown, who?: 'anna' | 'boris') => send(app, `/platno/${kod}/stav`, { method: 'POST', json: body, who });

describe('a new screen', () => {
	it('gets a code the first time it is asked, and the code opens its state', async () => {
		assert.match(kod, /^[A-Z0-9]{6}$/);
		const s = await state();
		assert.equal(s.claimed, false);
		assert.equal(s.name, '');
	});
	it('a code that is not a screen is 404, with its message', async () => {
		const res = await send(app, '/platno/NEEXISTUJE/stav?raz');
		assert.equal(res.status, 404);
		assert.equal(typeof ((await res.json()) as { message: unknown }).message, 'string');
	});
	it('the code\'s own page needs no account, and says whether the screen is known', async () => {
		const page = await pageData(app, `/platno/${kod}`);
		assert.equal(page.known, true);
		assert.equal(page.kod, kod);
		const unknown = await send(app, '/platno/NEEXISTUJE');
		assert.equal(unknown.status, 200);
	});
});

describe('the live state', () => {
	it('the state as it is now, as JSON, without a stream', async () => {
		const res = await send(app, `/platno/${kod}/stav?raz`);
		assert.equal(res.headers.get('cache-control'), 'no-store');
		assert.equal((await res.json() as { rev: number }).rev, 0);
	});
	it('a stream sends the whole state at once, as one event', async () => {
		const res = await send(app, `/platno/${kod}/stav`, { headers: { accept: 'text/event-stream' } });
		assert.equal(res.status, 200);
		assert.equal(res.headers.get('content-type'), 'text/event-stream');
		assert.equal(res.headers.get('cache-control'), 'no-store, no-transform');
		assert.equal(res.headers.get('x-accel-buffering'), 'no');
		const reader = res.body!.getReader();
		const { value } = await reader.read();
		await reader.cancel();
		const text = new TextDecoder().decode(value);
		assert.match(text, /^event: stav\ndata: \{/);
	});
	it('a stream of a screen that is not there is 404', async () => {
		assert.equal((await send(app, '/platno/NEEXISTUJE/stav')).status, 404);
	});
});

describe('the controller\'s moves', () => {
	it('a device cannot take a screen that belongs to no place: the answer says the device is not known', async () => {
		const res = await op({ op: 'premietac', id: 'notebook-1', meno: 'notebook' });
		assert.equal(res.status, 400);
		assert.deepEqual(await res.json(), { status: 400, message: 'Neznáme zariadenie.' });
	});
	it('a move without a device id is refused and says why', async () => {
		const res = await op({ op: 'premietac', id: '' }, 'anna');
		assert.equal(res.status, 400);
		assert.equal(typeof ((await res.json()) as { message: unknown }).message, 'string');
	});
	it('a signed-out body that is not JSON is refused as a sign-in, a signed-in one as bad input', async () => {
		const out = await send(app, `/platno/${kod}/stav`, { method: 'POST', body: 'nie je json', headers: { 'content-type': 'text/plain' } });
		assert.equal(out.status, 401);
		const inn = await send(app, `/platno/${kod}/stav`, { method: 'POST', body: 'nie je json', headers: { 'content-type': 'text/plain' }, who: 'anna' });
		assert.equal(inn.status, 400);
	});
	it('a move to a screen that is not there is 404', async () => {
		const res = await send(app, '/platno/NEEXISTUJE/stav', { method: 'POST', json: { op: 'premietac', id: 'x', meno: 'y' } });
		assert.equal(res.status, 404);
	});
	it('a songbook needs a sign-in to be loaded onto a screen; a signed-in one of a place is let in', async () => {
		const out = await op({ op: 'book', id: 1 });
		assert.equal(out.status, 401);
		const inside = await op({ op: 'book', id: 1 }, 'anna');
		assert.notEqual(inside.status, 500);
	});
});

describe('the files of a screen', () => {
	it('the musicians and the production pages open for a code that is there', async () => {
		assert.equal((await send(app, `/platno/${kod}/vystup`)).status, 200);
		assert.equal((await pageData(app, `/platno/${kod}/vystup`)).known, true);
		assert.equal((await pageData(app, `/platno/${kod}/vystup?ako=plne&pozadie=cierna`)).ako, 'plne');
	});
	it('a musicians\' page of a screen that is not claimed by a place goes back to Premietanie', async () => {
		const res = await send(app, `/platno/${kod}/hudobnik`);
		assert.equal(res.status, 303);
		assert.equal(res.headers.get('location'), '/premietanie');
	});
	it('the chords, the program, the stock and the app of the screen answer JSON for a code, 404 for none', async () => {
		for (const f of ['akordy.json', 'program.json', 'manifest.webmanifest']) {
			const ok = await send(app, `/platno/${kod}/${f}`);
			assert.equal(ok.status, 200, f);
			const none = await send(app, `/platno/NEEXISTUJE/${f}`);
			assert.equal(none.status, 404, f);
		}
		const manifest = await (await send(app, `/platno/${kod}/manifest.webmanifest`)).json() as { start_url: string; scope: string };
		assert.equal(manifest.start_url, `/platno/${kod}?premietac=1`);
		assert.equal(manifest.scope, '/platno/');
	});
	it('the stock of a screen that is not a place\'s is 404, and says so', async () => {
		const res = await send(app, `/platno/${kod}/zasoba.json`);
		assert.equal(res.status, 404);
		assert.deepEqual(await res.json(), { status: 404, message: 'Toto plátno nepatrí miestu.' });
	});
});

describe('the background of a screen', () => {
	// a background needs a screen of a place: the tests of the places (spolocenstva) do not reach it yet, see the report
	it('a background is sent as a file, never as a form', async () => {
		const res = await send(app, `/platno/${kod}/pozadie?name=a.jpg&size=3&at=0`, { method: 'POST', body: 'abc', headers: { 'content-type': 'text/plain' }, who: 'anna' });
		assert.equal(res.status, 415);
	});
	it('a screen of no place takes no background, signed in or not', async () => {
		const res = await send(app, `/platno/${kod}/pozadie?name=a.jpg&size=3&at=0`, { method: 'POST', body: 'abc', headers: { 'content-type': 'application/octet-stream' } });
		assert.equal(res.status, 404);
	});
	it('a file that is not there is 404', async () => {
		const res = await send(app, `/platno/${kod}/pozadie/neexistuje.jpg`);
		assert.equal(res.status, 404);
		assert.deepEqual(await res.json(), { status: 404, message: 'Také pozadie nie je.' });
	});
	it('a range of a file that is not there is 404 too', async () => {
		const res = await send(app, `/platno/${kod}/pozadie/neexistuje.mp4`, { headers: { range: 'bytes=0-1' } });
		assert.equal(res.status, 404);
	});
});

describe('actions of the premietanie page', () => {
	it('pustit without a sign-in goes back to Premietanie, as the page does', async () => {
		const res = await action(app, `/premietanie/${kod}`, {}, undefined, 'pustit');
		assert.equal(res.type, 'redirect');
		assert.equal(res.location, '/premietanie');
	});
});

// last: from here the screen is Anna's
describe('a screen someone runs', () => {
	const program = async () => (await send(app, `/platno/${kod}/program.json`)).json() as Promise<any>;
	it('is taken over by its code, and takes the songs its owner adds', async () => {
		const res = await action(app, '/premietanie', { kod, name: 'Kostol' }, 'anna', 'pridat');
		assert.equal(res.location, `/premietanie/${kod}`);
		assert.equal((await state()).name, 'Kostol');
		assert.equal((await op({ op: 'add', id: 10 }, 'anna')).status, 200);
		assert.deepEqual((await state()).queue, [10]);
	});
	it('takes a move with a byte order mark in front', async () => {
		const res = await send(app, `/platno/${kod}/stav`, { method: 'POST', body: '\ufeff{"op":"set","blank":true}', headers: { 'content-type': 'application/json' }, who: 'anna' });
		assert.equal(res.status, 200);
		assert.equal((await state()).blank, true);
	});
	it('fetches its program again when someone saves the slides of a song in it, or takes them back', async () => {
		const first = (await state()).prog;
		await action(app, '/lyrics/song/10/slajdy', { text: '[1]\nRučne napísané' }, 'boris', 'uloz');
		assert.equal((await state()).prog, first + 1);
		assert.match(JSON.stringify((await program()).songs), /Ručne napísané/);
		await action(app, '/lyrics/song/10/slajdy', { text: '' }, 'boris', 'navrh');
		assert.equal((await state()).prog, first + 2);
		assert.match(JSON.stringify((await program()).songs), /Sláva Bohu/);
	});
	it('stays as it was when the slides of a song outside its program change', async () => {
		const { prog, rev } = await state();
		await action(app, '/lyrics/song/12/slajdy', { text: '[1]\nInde' }, 'boris', 'uloz');
		const s = await state();
		assert.deepEqual([s.prog, s.rev], [prog, rev]);
	});
});

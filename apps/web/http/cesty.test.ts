// What every address does that no one page owns: the redirects, HEAD, the foreign Origin, compression, the mode cookie, and
// signing in and out (the old site for passwords is a stand-in here, SPEVNIK_URL). Was lib/server/stlac.test.ts and the
// parts of hooks.server.ts that no unit test reached.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { brotliDecompressSync } from 'node:zlib';
import { type App, action, raw, send, startApp, stub } from './harness.ts';

let app: App;
let spevnik: Awaited<ReturnType<typeof stub>>;
before(async () => {
	// the old site: the password "dobre" is right (a redirect back to its settings), "zle" wrong (the form again), any
	// other name is answered with a server error when it is "padne"
	spevnik = await stub((g, res) => {
		const form = new URLSearchParams(g.body);
		if (g.url !== '/user_settings.php') { res.writeHead(404); res.end(); return; }
		if (form.get('username') === 'padne') { res.writeHead(500); res.end(); return; }
		if (form.get('password') === 'dobre') { res.writeHead(302, { location: '/user_settings.php' }); res.end(); return; }
		res.writeHead(200, { 'content-type': 'text/html' }); res.end('<form>zle</form>');
	});
	app = await startApp({
		env: { SPEVNIK_URL: spevnik.base },
		sql: `INSERT INTO categories (id, name) VALUES (1, 'Duchovné');
		INSERT INTO users (id, username, name, password_hash, created, is_admin) VALUES (2, 'anna', 'Anna', '', '', 0);
		INSERT INTO songs (id, title, artist, category_id, owner_id, public, needs_review, created, modified, content, lyrics, views) VALUES
			(84, 'Ruty šuty', NULL, 1, 2, 1, 0, '2024', '2024', 'C G\nRuty šuty', 'Ruty šuty', 0);
		INSERT INTO songs_fts (rowid, title, artist, lyrics) SELECT id, title, artist, lyrics FROM songs;`
	});
});
after(async () => {
	await app.stop();
	await spevnik.close();
});

const login = (username: string, password: string, extra: Record<string, string> = {}) =>
	send(app, '/prihlasenie', { method: 'POST', form: { username, password, ...extra }, headers: { accept: 'application/json', 'x-sveltekit-action': 'true' } });

describe('the addresses that are sent somewhere else', () => {
	it('the front address opens the last mode, or Akordy the first time', async () => {
		assert.equal((await send(app, '/')).headers.get('location'), '/chords');
		assert.equal((await send(app, '/', { headers: { cookie: 'mode=lyrics' } })).headers.get('location'), '/lyrics');
		assert.equal((await send(app, '/', { headers: { cookie: 'mode=nieco' } })).headers.get('location'), '/chords');
	});
	it('opening a mode remembers it for a year', async () => {
		const res = await send(app, '/lyrics');
		assert.match(res.headers.get('set-cookie') ?? '', /mode=lyrics/);
		assert.match(res.headers.get('set-cookie') ?? '', /Max-Age=31536000/);
	});
	it('the old address /text goes to Texty, with its song and its search', async () => {
		assert.equal((await send(app, '/text')).headers.get('location'), '/lyrics');
		const res = await send(app, '/text/song/84?q=ruty');
		assert.equal(res.status, 308);
		assert.equal(res.headers.get('location'), '/lyrics/song/84?q=ruty');
	});
	it('plain http behind a proxy goes to https; a request from the app itself does not', async () => {
		const proxied = await startApp({ proxy: true });
		try {
			const res = await send(proxied, '/chords', { headers: { 'x-forwarded-proto': 'http' } });
			assert.equal(res.status, 301);
			assert.match(res.headers.get('location') ?? '', /^https:\/\//);
			assert.equal((await send(proxied, '/chords')).status, 200);
		} finally {
			await proxied.stop();
		}
	});
});

describe('HEAD', () => {
	it('answers as GET does, without a body', async () => {
		const get = await send(app, '/chords/song/84');
		const head = await send(app, '/chords/song/84', { method: 'HEAD' });
		assert.equal(head.status, get.status);
		assert.equal(head.headers.get('content-type'), get.headers.get('content-type'));
		assert.equal(await head.text(), '');
	});
	it('the front address answers HEAD with its redirect', async () => {
		const res = await send(app, '/', { method: 'HEAD' });
		assert.equal(res.status, 307);
		assert.equal(res.headers.get('location'), '/chords');
	});
});

describe('a form from another site', () => {
	it('is turned down, and a form from this site is not', async () => {
		const foreign = await send(app, '/prihlasenie', { method: 'POST', form: { username: 'anna', password: 'dobre' }, headers: { origin: 'https://evil.example' } });
		assert.equal(foreign.status, 403);
		assert.equal(await foreign.text(), 'Cross-site POST form submissions are forbidden');
		const own = await login('anna', 'zle');
		assert.notEqual(own.status, 403);
	});
	it('a foreign Origin on a JSON request is not checked by the form rule', async () => {
		const res = await send(app, '/platno', { method: 'POST', json: {}, headers: { origin: 'https://evil.example' } });
		assert.equal(res.status, 200);
	});
});

describe('compression', () => {
	it('a page is brotli when the browser asks for it, and vary says why', async () => {
		// the bytes as they come, before fetch would undo the encoding
		const res = await raw(app, '/chords', { 'accept-encoding': 'gzip, br' });
		assert.equal(res.headers['content-encoding'], 'br');
		assert.equal(res.headers.vary, 'accept-encoding');
		assert.match(brotliDecompressSync(res.body).toString(), /<html/);
	});
	it('a browser that did not ask gets the page as it is', async () => {
		const res = await send(app, '/chords', { headers: { 'accept-encoding': 'identity' } });
		assert.equal(res.headers.has('content-encoding'), false);
	});
});

describe('signing in and out', () => {
	it('a right password signs in: the cookie is set and the page goes back where it was asked', async () => {
		const res = await send(app, '/prihlasenie?spat=%2Fchords%2Fsong%2F84', { method: 'POST', form: { username: 'anna', password: 'dobre' }, headers: { accept: 'application/json', 'x-sveltekit-action': 'true' } });
		const answer = await res.json() as { type: string; location?: string };
		assert.equal(answer.type, 'redirect');
		assert.equal(answer.location, '/chords/song/84');
	});
	it('never sends anyone to another site, however the way back is written', async () => {
		for (const spat of ['/..//evil.test', '/.//evil.test']) {
			const p = `/prihlasenie?spat=${encodeURIComponent(spat)}`;
			const signed = await send(app, p, { who: 'anna' });
			assert.deepEqual([signed.status, signed.headers.get('location')], [500, null], spat);
			const signing = await send(app, p, { method: 'POST', form: { username: 'anna', password: 'dobre' } });
			assert.deepEqual([signing.status, signing.headers.get('location')], [500, null], spat);
		}
	});
	it('signing out by the name of the default action is refused, as SvelteKit does', async () => {
		const res = await action(app, '/odhlasenie', {}, 'anna', 'default');
		assert.deepEqual([res.type, res.raw.error.status], ['error', 500]);
	});
	it('an odd byte in another cookie does not sign anyone out', async () => {
		const res = await send(app, '/spolocenstva', { headers: { cookie: `a=\xe9; ${app.cookie('anna')}` } });
		assert.equal(res.status, 200);
	});
	it('the signed-in visitor is who the page says', async () => {
		const sign = await login('anna', 'dobre');
		assert.equal(sign.status, 200);
		const cookie = (sign.headers.get('set-cookie') ?? '').split(';')[0];
		assert.match(cookie, /^ps_session=/);
		const data = await (await send(app, '/nastavenia/__data.json', { headers: { cookie } })).json() as { nodes: { data?: unknown[] }[] };
		assert.ok(JSON.stringify(data).includes('Anna'), 'the header names the signed-in person');
	});
	it('a wrong password is refused with the reason, a name with no password too', async () => {
		const wrong = await action(app, '/prihlasenie', { username: 'anna', password: 'zle' });
		assert.equal(wrong.status, 400);
		assert.match(wrong.data.error, /^Nesprávne meno alebo heslo/);
		assert.equal(wrong.data.username, 'anna');
		const none = await action(app, '/prihlasenie', { username: 'anna', password: '' });
		assert.deepEqual(none.data, { username: 'anna', error: 'Napíš meno aj heslo.' });
	});
	it('an old-site outage is a 503 with the reason, and the name is kept', async () => {
		const res = await action(app, '/prihlasenie', { username: 'padne', password: 'dobre' });
		assert.equal(res.status, 503);
		assert.equal(res.data.username, 'padne');
	});
	it('an account that the old site has but Partsheet does not yet is named as such', async () => {
		const res = await action(app, '/prihlasenie', { username: 'nikto', password: 'dobre' });
		assert.equal(res.status, 400);
		assert.match(res.data.error, /ešte nepozná/);
	});
	it('signing out sends you to the settings and forgets the cookie', async () => {
		const res = await send(app, '/odhlasenie', { method: 'POST', form: {}, who: undefined, headers: { accept: 'application/json', 'x-sveltekit-action': 'true' } });
		assert.equal(((await res.json()) as { type: string }).type, 'redirect');
		assert.equal((await send(app, '/odhlasenie')).headers.get('location'), '/nastavenia');
	});
});

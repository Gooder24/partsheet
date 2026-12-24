// A community's songbooks, its people and the projector of a place over HTTP, and the background file of a screen.
// Follows lib/server/spolocenstva.test.ts step by step: each test goes on from what the one before it left.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { type App, type Who, action, pageData, send, startApp } from './harness.ts';

let app: App;
before(async () => {
	app = await startApp({
		sql: `INSERT INTO users (id, username, name, password_hash, created) VALUES (2, 'anna', 'Anna', '', ''), (3, 'boris', 'Boris', '', ''), (4, 'cyril', 'Cyril', '', '');
		INSERT INTO categories (id, name) VALUES (1, 'Duchovné');
		INSERT INTO songs (id, title, category_id, owner_id, public, needs_review, created, modified, content, lyrics) VALUES
			(10, 'Prvá', 1, 2, 1, 0, '', '', 'G   C' || char(10) || '1. Slová prvej', ''), (11, 'Druhá', 1, 2, 1, 0, '', '', '1. Slová druhej', ''), (12, 'Tretia', 1, 2, 1, 0, '', '', '1. Slová tretej', '');
		INSERT INTO songbooks (id, name, description, owner_id, public, created, modified, categories, songs) VALUES
			(5, 'Omša', '', 2, 1, '2026-06-01', '2026-06-01', '1-Omša', '1-12,1-10,'), (6, 'Všetky', '', 2, 1, '2026-06-02', '2026-06-02', '', '1-10,1-11,1-12,'), (7, 'Cudzí', '', 3, 1, '2026-06-02', '2026-06-02', '', '1-11,');`
	});
});
after(() => app.stop());

const uloz = (id: number, name: string, songs: number[], kam: unknown, who: Who = 'anna') =>
	action(app, `/manager/${id}/upravit`, { name, description: '', chapters: JSON.stringify([{ name: 'Omša', songs }]), kam: JSON.stringify(kam) }, who, 'ulozit');
const kam = async (id: number) => (await pageData(app, `/manager/${id}`)).kam;
const spol = (id: number, who?: Who) => pageData(app, `/spolocenstva/${id}`, who);
const ludia = (co: string, form: Record<string, string>, who: Who = 'anna') => action(app, '/spolocenstva/1', form, who, co);

describe('a songbook has a community and maybe a place', () => {
	it('an old one may stay without a community', async () => {
		assert.equal((await uloz(6, 'Všetky', [10, 11, 12], { spolocenstvo: null })).type, 'redirect');
		assert.equal(await kam(6), null);
	});
	it('makes both on the spot, and without a place it is portable', async () => {
		assert.equal((await uloz(5, 'Omša', [12, 10], { spolocenstvo: { meno: 'Zbor  Skúška' }, miesto: { meno: 'Kostol', druh: 'kostol' } })).type, 'redirect');
		assert.deepEqual(await kam(5), { spolocenstvo: { id: 1, meno: 'Zbor Skúška' }, miesto: { id: 1, meno: 'Kostol' } });
		assert.equal((await uloz(6, 'Všetky', [10, 11, 12], { spolocenstvo: 1, miesto: null })).type, 'redirect');
		assert.deepEqual(await kam(6), { spolocenstvo: { id: 1, meno: 'Zbor Skúška' }, miesto: null });
		assert.match((await uloz(5, 'Omša', [12, 10], { spolocenstvo: { meno: 'zbor skúška' } })).data.error, /už je/);
		assert.match((await uloz(5, 'Omša', [12, 10], { spolocenstvo: 1, miesto: { meno: 'KOSTOL' } })).data.error, /už je/);
	});
	it('once it has a community it cannot lose it, and nobody puts one into a community they are not in', async () => {
		assert.match((await uloz(5, 'Omša', [12, 10], { spolocenstvo: null })).data.error, /Vyber spoločenstvo/);
		assert.match((await uloz(7, 'Cudzí', [11], { spolocenstvo: 1 }, 'boris')).data.error, /nie si/);
	});
});

describe('people', () => {
	it('join by the link, change the songbooks, and only who runs it removes them', async () => {
		assert.equal((await send(app, '/manager/5/upravit', { who: 'boris' })).status, 403);
		const pozvanka = new URL((await spol(1, 'anna')).pozvanka).pathname;
		assert.equal((await spol(1, 'boris')).pozvanka, null);
		assert.equal((await send(app, '/pozvanka/zle', { who: 'boris' })).status, 404);
		for (let i = 0; i < 2; i++) assert.equal((await action(app, pozvanka, {}, 'boris')).location, '/spolocenstva/1');
		assert.deepEqual((await spol(1, 'boris')).ludia.map((c: any) => c.meno), ['Anna', 'Boris']);
		assert.equal((await send(app, '/manager/5/upravit', { who: 'boris' })).status, 200);
		assert.equal((await pageData(app, '/miesta/1', 'boris')).upravi, true);
		assert.equal((await pageData(app, '/miesta/1', 'cyril')).upravi, false);
		assert.match((await ludia('pridat', { koho: 'cyril' }, 'boris')).data.error, /len ten/);
	});
	it('can be written down without an account, who then cannot run it', async () => {
		for (const koho of ['Teta Mária', 'CYRIL']) assert.equal((await ludia('pridat', { koho })).type, 'success');
		assert.match((await ludia('pridat', { koho: 'cyril' })).data.error, /už je/);
		const teta = (await spol(1, 'anna')).ludia.find((c: any) => c.meno === 'Teta Mária');
		assert.match((await ludia('spravca', { kto: String(teta.i), meno: teta.meno, ano: '1' })).data.error, /nemá účet/);
		assert.match((await ludia('odobrat', { kto: String(teta.i), meno: 'Niekto iný' })).data.error, /zmenil/);
		assert.equal((await ludia('odobrat', { kto: String(teta.i), meno: teta.meno })).type, 'success');
	});
	it('cannot leave a community without anyone to run it', async () => {
		assert.match((await ludia('odist', {})).data.error, /aspoň jedného správcu/);
		const b = (await spol(1, 'anna')).ludia.find((c: any) => c.meno === 'Boris');
		assert.equal((await ludia('spravca', { kto: String(b.i), meno: b.meno, ano: '1' })).type, 'success');
		assert.equal((await ludia('odist', {})).location, '/spolocenstva');
		const { pozvanka } = await spol(1, 'boris');
		assert.equal((await action(app, new URL(pozvanka).pathname, {}, 'anna')).location, '/spolocenstva/1');
	});
	it('a new invitation ends the old one', async () => {
		const stara = new URL((await spol(1, 'boris')).pozvanka).pathname;
		assert.equal((await ludia('pozvanka', {}, 'boris')).type, 'success');
		assert.equal((await send(app, stara, { who: 'cyril' })).status, 404);
	});
});

describe('the projector of a place', () => {
	let kod = '';
	const stav = async (k = kod) => (await (await send(app, `/platno/${k}/stav?raz`)).json()) as any;
	const op = async (json: unknown, who?: Who) => { const r = await send(app, `/platno/${kod}/stav`, { json, who }); return { status: r.status, ...(await r.json() as any) }; };
	/** Listens to a screen's stream; `dalsi` reads on until the text it has got matches. */
	const pocuvaj = async (k: string) => {
		const zrus = new AbortController();
		const res = await send(app, `/platno/${k}/stav`, { signal: zrus.signal });
		assert.equal(res.headers.get('content-type'), 'text/event-stream');
		const citac = res.body!.pipeThrough(new TextDecoderStream()).getReader();
		let text = '';
		return { stop: () => zrus.abort(), dalsi: async (re: RegExp) => { while (!re.test(text)) { const { value, done } = await citac.read(); assert.ok(!done, text); text += value; } } };
	};
	const vidno = (s: any) => ({ queue: s.queue, pos: s.pos });
	it('is there once, loaded with the newest songbook of the place in its order', async () => {
		const kde = (await action(app, '/miesta/1', {}, 'boris', 'premietat')).location!;
		kod = kde.match(/^\/platno\/([A-Z2-9]{6})\?premietac=1$/)![1];
		assert.equal((await action(app, '/miesta/1', {}, 'anna', 'premietat')).location, kde);
		const s = await stav();
		assert.deepEqual([s.name, s.miesto, s.claimed], ['Kostol', { id: 1, meno: 'Kostol' }, true]);
		await op({ op: 'book', id: 5 }, 'anna');
		const n = await stav();
		assert.deepEqual([n.kniha, n.from, n.queue, n.pos], [5, 'Omša', [12, 10], { song: 0, step: -1 }]);
	});
	it('belongs to the device that took it last', async () => {
		await op({ op: 'premietac', id: 'notebook-1', meno: 'notebook' });
		const s = await op({ op: 'premietac', id: 'tablet-22', meno: 'iPad' });
		assert.deepEqual([s.zariadenie.id, s.zariadenie.meno], ['tablet-22', 'iPad']);
		assert.equal((await op({ op: 'premietac', id: '' })).status, 400);
	});
	it('takes the songbooks of its place and the portable ones of its community without signing in, no other', async () => {
		const z = (await (await send(app, `/platno/${kod}/zasoba.json`)).json()) as any;
		assert.deepEqual(z.knihy.map((k: any) => [k.name, k.ids]).sort(), [['Omša', [12, 10]], ['Všetky', [10, 11, 12]]]);
		assert.deepEqual(z.piesne[12].steps[0].lines, ['Slová tretej']);
		assert.equal((await op({ op: 'book', id: 6 })).kniha, 6);
		for (const o of [{ op: 'book', id: 7 }, { op: 'queue', ids: [10] }]) {
			const r = await op(o);
			assert.deepEqual([r.status, r.message], [401, 'Na toto sa treba prihlásiť.']);
		}
	});
	it('follows a saved songbook and stays on the song that is on, and tells it to whoever listens', async () => {
		await op({ op: 'book', id: 5 }, 'anna');
		await op({ op: 'set', pos: { song: 1, step: 0 } });
		const { dalsi, stop } = await pocuvaj(kod);
		await dalsi(/\n\n/);
		await uloz(5, 'Omša', [10, 11, 12], { spolocenstvo: 1, miesto: 1 });
		await dalsi(/"queue":\[10,11,12\]/);
		stop();
		assert.deepEqual(vidno(await stav()), { queue: [10, 11, 12], pos: { song: 0, step: 0 } });
		// a program changed by hand is left as it is
		await op({ op: 'queue', ids: [11, 10] }, 'anna');
		await uloz(5, 'Omša', [10, 12, 11], { spolocenstvo: 1, miesto: 1 });
		const s = await stav();
		assert.deepEqual([s.queue, s.kniha], [[11, 10], null]);
	});
	it('a move made without a signal finds its song in the new order, and ends when another device took over', async () => {
		const [prva, druha] = (await stav()).queue;
		const pos = async (o: object) => (await op(o)).pos;
		const tam = { song: 1, step: 1 };
		await op({ op: 'premietac', id: 'tablet-22', meno: 'iPad' });
		assert.deepEqual(await pos({ op: 'set', pos: { song: 0, step: 1 }, co: { id: druha, n: 0, z: 1 }, od: 'tablet-22' }), tam);
		assert.deepEqual(await pos({ op: 'set', pos: { song: 0, step: 0 }, co: { id: 987654, n: 0, z: 1 }, od: 'tablet-22' }), tam);
		await op({ op: 'premietac', id: 'notebook-1', meno: 'notebook' });
		assert.deepEqual(await pos({ op: 'set', pos: { song: 0, step: 0 }, co: { id: prva, n: 0, z: 1 }, od: 'tablet-22' }), tam);
		assert.deepEqual(await pos({ op: 'book', id: 5, od: 'tablet-22' }), tam);
		assert.equal((await op({ op: 'premietac', id: 'tablet-22', meno: 'iPad', pred: 3_600_000 })).zariadenie.id, 'notebook-1');
		assert.equal((await op({ op: 'premietac', id: 'tablet-22', meno: 'iPad', pred: 0 })).zariadenie.id, 'tablet-22');
		assert.deepEqual(await pos({ op: 'set', pos: { song: 0, step: 0 }, co: { id: prva, n: 0, z: 1 } }), { song: 0, step: 0 });
	});
	it('gives the musicians the chords in the key of the songbook', async () => {
		app.json('songbook-keys.json', { 5: { 10: 'A' } });
		await op({ op: 'book', id: 5 }, 'anna');
		const a = ((await (await send(app, `/platno/${kod}/akordy.json`)).json()) as any).songs.find((x: any) => x.id === 10);
		assert.equal(a.key, 'A');
		assert.match(a.content, /^A\s+D\n1\. Slová prvej$/);
	});
	it('changes its look within bounds, and says what is missing', async () => {
		const zle = async (o: object, re: RegExp) => { const r = await op(o, 'anna'); assert.equal(r.status, 400); assert.match(r.message, re); };
		await zle({ op: 'look', url: 'http://example.com/a.jpg' }, /https:\/\//);
		await zle({ op: 'look', bg: 'video' }, /Najprv zadaj/);
		await zle({ op: 'name', name: '  ' }, /potrebuje meno/);
		await zle({ op: 'nic' }, /Neznámy pokyn/);
		const { look } = await op({ op: 'look', url: 'https://example.com/a.mp4', tma: 99, pismo: 12.4 }, 'anna');
		assert.deepEqual([look.bg, look.url, look.tma, look.pismo], ['video', 'https://example.com/a.mp4', 80, 60]);
	});

	const kus = (telo: Uint8Array, at: number, size: number, name = 'more.JPG', who: Who | undefined = 'anna') =>
		send(app, `/platno/${kod}/pozadie?name=${name}&size=${size}&at=${at}`, { method: 'POST', body: telo as BodyInit, headers: { 'content-type': 'application/octet-stream' }, who });
	it('takes a background file in pieces and serves it whole or a range of it', async () => {
		const subor = Uint8Array.from({ length: 300_000 }, (_, i) => (i * 7) % 251);
		const prvy = await kus(subor.slice(0, 200_000), 0, subor.length);
		assert.deepEqual(await prvy.json(), { done: false, at: 200_000 });
		assert.deepEqual(await (await kus(subor.slice(200_000), 200_000, subor.length)).json(), { done: true, at: 300_000 });
		const { look } = await stav();
		assert.equal(look.bg, 'obrazok');
		assert.match(look.url, new RegExp(`^/platno/${kod}/pozadie/${kod}-[0-9a-f]{8}\\.jpg$`));
		const cely = await send(app, look.url);
		assert.deepEqual(['content-type', 'accept-ranges', 'content-length', 'cache-control'].map((h) => cely.headers.get(h)), ['image/jpeg', 'bytes', '300000', 'public, max-age=31536000, immutable']);
		assert.deepEqual(new Uint8Array(await cely.arrayBuffer()), subor);
		for (const [range, od, po] of [['bytes=100-199', 100, 200], ['bytes=299990-', 299_990, 300_000], ['bytes=-5', 299_995, 300_000], ['bytes=299999-999999', 299_999, 300_000]] as const) {
			const cast = await send(app, look.url, { headers: { range } });
			assert.equal(cast.status, 206, range);
			assert.equal(cast.headers.get('content-range'), `bytes ${od}-${po - 1}/300000`);
			assert.deepEqual(new Uint8Array(await cast.arrayBuffer()), subor.slice(od, po), range);
		}
		const mimo = await send(app, look.url, { headers: { range: 'bytes=300000-' } });
		assert.deepEqual([mimo.status, mimo.headers.get('content-range')], [416, 'bytes */300000']);
		// the next one takes the place of the one before it
		assert.equal((await kus(subor.slice(0, 10), 0, 10, 'video.mp4')).status, 200);
		assert.equal((await stav()).look.bg, 'video');
		assert.equal((await send(app, look.url)).status, 404);
	});
	it('refuses a background that is not a picture or a video, is too big or lost a piece', async () => {
		const b = new Uint8Array(10);
		for (const [r, status, re] of [[kus(b, 0, 10, 'a.exe'), 400, /obrázok \(JPG/], [kus(b, 0, 201 * 1024 * 1024), 400, /priveľký/], [kus(b, 5, 10), 400, /pokazilo/], [kus(b, 90, 100), 400, /prerušilo/], [send(app, `/platno/${kod}/pozadie?name=a.jpg&size=10&at=0`, { method: 'POST', body: b as BodyInit, headers: { 'content-type': 'application/octet-stream' } }), 401, /prihlásiť/]] as const) {
			const res = await r;
			assert.equal(res.status, status);
			assert.match(((await res.json()) as any).message, re);
		}
	});

	it('takes over a waiting screen, which is told where to go, and is not let go from the controller', async () => {
		const caka = ((await (await send(app, '/platno', { json: {} })).json()) as any).kod;
		const { dalsi, stop } = await pocuvaj(caka);
		assert.equal((await action(app, '/miesta/1', { kod: caka }, 'boris', 'obrazovka')).type, 'success');
		await dalsi(new RegExp(`"presun":"${kod}"`));
		stop();
		assert.equal((await send(app, `/platno/${caka}/stav?raz`)).status, 404);
		assert.match((await action(app, '/miesta/1', { kod }, 'boris', 'obrazovka')).data.error, /nečaká/);
		await action(app, `/premietanie/${kod}`, {}, 'boris', 'pustit');
		assert.equal((await stav()).claimed, true);
		assert.deepEqual((await pageData(app, '/premietanie', 'boris')).screens, []);
	});
	it('goes with the place, whose songbooks are portable then', async () => {
		assert.match((await action(app, '/miesta/1', {}, 'boris', 'zrusit')).data.error, /len ten/);
		assert.equal((await action(app, '/miesta/1', {}, 'anna', 'zrusit')).location, '/spolocenstva');
		assert.equal((await send(app, `/platno/${kod}/stav?raz`)).status, 404);
		assert.deepEqual(await kam(5), { spolocenstvo: { id: 1, meno: 'Zbor Skúška' }, miesto: null });
		assert.equal((await ludia('zrusit', {}, 'boris')).location, '/spolocenstva');
		assert.equal(await kam(5), null);
	});
});

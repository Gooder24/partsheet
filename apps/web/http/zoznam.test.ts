// The catalogue at /zoznam over HTTP: who sees what, the filters, states and XP. Follows lib/server/zoznam.test.ts,
// which stays for what only the sync script calls (naplnKatalog). The catalogue is written by that same function.
import assert from 'node:assert/strict';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, beforeEach, describe, it } from 'node:test';
import { naplnKatalog, otvorZoznam, type Piesen, type Polozka } from '../src/lib/server/zoznamDb.ts';
import { type App, type Who, action, pageData, send, startApp } from './harness.ts';

const V = (n: number) => `video${String(n).padStart(6, '0')}`;
const yt = (n: number) => `https://www.youtube.com/watch?v=${V(n)}`;
const S = (n: number) => `spotify${String(n).padStart(15, '0')}`;
const K = (n: number) => (n === 7 ? `yt:${V(7)}` : `sp:${S(n)}:${n}`);
const polozka = (n: number, o: Partial<Polozka> = {}): Polozka => ({ key: `sp:${S(n)}:${n}`, pozicia: n, title: `Pieseň ${n}`, artist: 'Zbor', spotifyId: S(n), inSpotify: true, ytId: V(n), ...o });
const katalog = () => [
	polozka(1), polozka(2), polozka(3), polozka(4, { ytId: null }), polozka(5, { zaklad: 'edge', poznamka: 'Rap' }), polozka(6, { zaklad: 'plan' }),
	polozka(7, { key: 'yt:' + V(7), pozicia: null, spotifyId: null, inSpotify: false }), polozka(8, { lenClen: true })
];

let app: App;
let zdb: DatabaseSync;
let pdb: DatabaseSync;
before(async () => {
	app = await startApp({
		sql: `INSERT INTO categories (id, name) VALUES (1, 'Duchovné');
		INSERT INTO users (id, username, name, password_hash, created, is_admin) VALUES (1, 'sef', 'Šéf', '', '', 1), (2, 'anna', 'Anna', '', '', 0), (3, 'boris', 'Boris', '', '', 0);
		INSERT INTO user_xp (user_id, special) VALUES (2, 90);`
	});
	zdb = otvorZoznam(path.join(app.dir, 'zoznam.sqlite'));
	pdb = new DatabaseSync(app.db, { timeout: 5000 });
});
after(async () => { zdb.close(); pdb.close(); await app.stop(); });

const piesen = (id: number, title: string, o: { public?: number; review?: number; owner?: number; youtube?: string | null } = {}) => {
	pdb.prepare("INSERT INTO songs (id, title, artist, category_id, owner_id, public, needs_review, youtube, created, modified, content, lyrics) VALUES (?, ?, 'Zbor', 1, ?, ?, ?, ?, '', '', 'la', 'la')")
		.run(id, title, o.owner ?? 2, o.public ?? 1, o.review ?? 0, o.youtube ?? null);
	pdb.prepare("INSERT INTO songs_fts (rowid, title, artist, lyrics) VALUES (?, ?, 'Zbor', 'la')").run(id, title);
};
const napln = (p = katalog()) => naplnKatalog(zdb, p, pdb.prepare('SELECT id, title, artist, youtube FROM songs').all() as Piesen[]);
beforeEach(() => {
	pdb.exec("BEGIN; DELETE FROM song_tags; DELETE FROM songs; INSERT INTO songs_fts(songs_fts) VALUES('delete-all')");
	zdb.exec('BEGIN; DELETE FROM polozky; DELETE FROM rucne; DELETE FROM pocuvania; DELETE FROM xp_events; COMMIT');
	piesen(10, 'Pieseň 1');
	piesen(11, 'Iný názov', { youtube: yt(2), review: 1 });
	piesen(12, 'Pieseň 3', { public: 0, review: 1 });
	pdb.exec('COMMIT');
	napln();
});

const strana = (who?: Who, q = '') => pageData(app, `/zoznam${q ? `?${q}` : ''}`, who);
const riadok = async (n: number, who?: Who) => { const d = await strana(who, `p=${encodeURIComponent(K(n))}`); return d.vybrana ? d.detail : null; };
const kluce = async (q: string, who?: Who) => ((await strana(who, q)).riadky as { key: string }[]).map((r) => r.key);
const urob = (co: string, n: number, form: Record<string, string> = {}, who: Who = 'anna') => action(app, '/zoznam', { key: K(n), ...form }, who, co);
const chyba = async (co: string, n: number, form: Record<string, string> = {}, who: Who = 'anna') => {
	const a = await urob(co, n, form, who);
	assert.equal(a.type, 'failure', JSON.stringify(a.raw));
	assert.equal(a.status, 400);
	assert.equal(a.data.co, co);
	return a.data.chyba as string;
};
const ok = async (co: string, n: number, form: Record<string, string> = {}, who: Who = 'anna') => {
	const a = await urob(co, n, form, who);
	assert.equal(a.type, 'success', JSON.stringify(a.raw));
	assert.deepEqual(a.data, { ok: true });
};
const xp = (u: string) => (zdb.prepare('SELECT COALESCE(sum(body), 0) AS n FROM xp_events WHERE username = ?').get(u) as { n: number }).n;
const song = (o: Record<string, string> = {}) => ({ title: 'Pieseň 4', artist: 'Zbor', content: 'la la', visibility: 'review', capo: '0', ...o });
const id = (location?: string) => Number(location?.match(/\/song\/(\d+)/)?.[1]);
/** As if the person had pressed play half a minute earlier. */
const vypocul = (n: number, who: Who) => zdb.prepare('UPDATE pocuvania SET zacate = zacate - 31000 WHERE key = ? AND username = ?').run(K(n), who);

describe('who sees what', () => {
	it('a private song is not told to anyone else, its row looks missing', async () => {
		const a = await riadok(3, 'anna');
		assert.equal(a.stav, 'review');
		assert.deepEqual(a.piesen, { id: 12, upravi: true, video: false });
		for (const who of ['boris', undefined] as const) {
			const d = await riadok(3, who);
			assert.equal(d.stav, 'none');
			assert.equal(d.piesen, null);
		}
		const nova = await pageData(app, `/chords/nova?zoznam=${encodeURIComponent(K(3))}`, 'boris');
		assert.deepEqual(nova.zoznam, { key: K(3), title: 'Pieseň 3', artist: 'Zbor', yt: V(3), piesen: null, skryta: true });
	});
	it('a row for members is hidden from visitors, and visitors get no names', async () => {
		assert.equal(await riadok(8), null);
		assert.equal((await strana()).celkom.spolu, 7);
		assert.equal((await strana('anna')).celkom.spolu, 8);
		await ok('clen', 4, { clen: 'anna' }, 'boris');
		assert.equal((await riadok(4, 'anna')).clen, 'anna');
		const pre = await strana(undefined, `p=${encodeURIComponent(K(4))}`);
		assert.deepEqual([pre.pas.ja, pre.pas.rebricek, pre.pas.clenovia, pre.detail.clen], [null, [], [], null]);
		assert.ok(!JSON.stringify(pre).includes('anna'));
	});
	it('a visitor who wants to change something is sent to sign in', async () => {
		for (const co of ['stav', 'clen', 'poznamka', 'odkaz', 'spoj', 'pocuvaj', 'verdikt', 'nahodna', 'dalsia']) {
			const a = await action(app, '/zoznam', { key: K(1) }, undefined, co);
			assert.equal(a.type, 'redirect', co);
			assert.equal(decodeURIComponent(a.location!), '/prihlasenie?spat=/zoznam', co);
		}
	});
	it('the page is never stored', async () => assert.equal((await send(app, '/zoznam')).headers.get('cache-control'), 'private, no-store'));
});

describe('the list', () => {
	it('filters by where a song is and counts every state', async () => {
		assert.deepEqual(await kluce('playlist=sp', 'anna'), [K(4)]);
		assert.deepEqual(await kluce('playlist=yt', 'anna'), [K(7)]);
		assert.deepEqual(await kluce('playlist=v', 'anna'), [K(1), K(2), K(3)]);
		assert.deepEqual(await kluce('playlist=mimo&stav=plan', 'anna'), [K(6)]);
		assert.deepEqual((await strana('anna')).pocty, { done: 1, review: 2, plan: 1, work: 0, edge: 1, none: 3 });
	});
	it('searches title, artist, note and position', async () => {
		assert.deepEqual(await kluce('q=%234', 'anna'), [K(4)]);
		assert.deepEqual(await kluce('q=piesen+rap', 'anna'), [K(5)]);
		assert.deepEqual(await kluce('q=nic+take', 'anna'), []);
	});
	it('shows mine and free ones, and only to someone signed in', async () => {
		await ok('clen', 4, { clen: 'anna' }, 'boris');
		assert.deepEqual(await kluce('kto=moje', 'anna'), [K(4)]);
		assert.ok(!(await kluce('kto=volne', 'anna')).includes(K(4)));
		assert.equal((await kluce('kto=moje')).length, 7);
	});
	it('goes by fifty rows, and opens the page of the song in the address', async () => {
		napln([...katalog(), ...Array.from({ length: 60 }, (_, i) => polozka(100 + i))]);
		const druha = await strana('anna', `p=${encodeURIComponent(K(159))}`);
		assert.deepEqual([druha.strana, druha.stran, druha.riadky.length, druha.detail.title], [2, 2, 18, 'Pieseň 159']);
		assert.equal((await strana('anna', 'strana=99')).strana, 2);
		assert.equal((await strana('anna')).riadky.length, 50);
	});
});

describe('state and assignment', () => {
	it('taking a song starts the work, letting it go puts it back to the plan', async () => {
		await ok('clen', 6, { ja: '1' });
		let d = await riadok(6, 'anna');
		assert.deepEqual([d.stav, d.clen], ['work', 'anna']);
		await ok('clen', 6, { nikto: '1' });
		d = await riadok(6, 'anna');
		assert.deepEqual([d.stav, d.clen], ['plan', null]);
		assert.match(await chyba('clen', 6, { clen: 'nikto taky' }), /nemáme/);
	});
	it('done and review come from the song: only who may edit it changes them', async () => {
		assert.match(await chyba('stav', 2, { stav: 'done' }, 'boris'), /správca/);
		assert.match(await chyba('stav', 4, { stav: 'done' }), /pridaj pieseň/);
		assert.match(await chyba('stav', 1, { stav: 'plan' }), /už v spevníku/);
		assert.equal(await chyba('stav', 1, { stav: 'hocico' }), 'Vyber stav.');
		await ok('stav', 2, { stav: 'done' });
		assert.equal((await riadok(2)).stav, 'done');
		assert.deepEqual(app.sql('SELECT needs_review FROM songs WHERE id = 11'), [{ needs_review: 0 }]);
		assert.ok(app.readJson<any[]>('local-songs.json')?.some((s) => s.id === 11 && s.fixed === true));
	});
	it('a disputed song can be put back by anyone to the state it has anyway', async () => {
		await ok('stav', 1, { stav: 'edge' });
		assert.equal((await riadok(1, 'anna')).stav, 'edge');
		await ok('stav', 1, { stav: 'done' }, 'boris');
		assert.equal((await riadok(1)).stav, 'done');
	});
	it('a wrongly tied song can be untied and tied back', async () => {
		await ok('spoj', 1, { piesen: '0' });
		napln();
		const d = await riadok(1, 'anna');
		assert.deepEqual([d.stav, d.piesen, d.menovci], ['none', null, [{ id: 10, title: 'Pieseň 1', artist: 'Zbor' }]]);
		assert.match(await chyba('spoj', 1, { piesen: '12' }, 'boris'), /nemáme/);
		await ok('spoj', 1, { piesen: '10' });
		assert.equal((await riadok(1)).stav, 'done');
		assert.equal(xp('anna'), 0);
	});
	it('a note is kept with single spaces, too long a one is refused', async () => {
		await ok('poznamka', 4, { poznamka: ' Skúsiť   v D ' });
		assert.equal((await riadok(4)).poznamka, 'Skúsiť v D');
		assert.match(await chyba('poznamka', 4, { poznamka: 'a'.repeat(301) }), /300/);
		assert.match(await chyba('poznamka', 99, { poznamka: 'x' }), /nemáme/);
	});
});

describe('XP', () => {
	it('+25 for a checked song once per person, however often it goes back, said once in a cookie', async () => {
		const overit = () => send(app, '/zoznam?/stav', { form: { key: K(2), stav: 'done' }, who: 'anna', headers: { accept: 'application/json', 'x-sveltekit-action': 'true' } });
		const zisk = (r: Response) => r.headers.getSetCookie().filter((c) => c.includes(encodeURIComponent('"body"'))).map((c) => JSON.parse(decodeURIComponent(c.split(';')[0].split('=').slice(1).join('='))));
		assert.deepEqual(zisk(await overit()), [[{ body: 25, popis: 'Pieseň overená s nahrávkou' }]]);
		await ok('stav', 2, { stav: 'review' });
		assert.deepEqual(zisk(await overit()), []);
		assert.equal(xp('anna'), 25);
	});
	it('a private draft saved in the editor is not a check', async () => {
		assert.equal((await action(app, '/chords/song/12/upravit', song({ title: 'Pieseň 3', visibility: 'private', youtube: yt(3) }), 'anna')).type, 'redirect');
		assert.equal(xp('anna'), 0);
	});
	it('+20 for a song from the list, not again after deleting it, none for a song outside the list', async () => {
		await ok('clen', 4, { ja: '1' });
		const nova = id((await action(app, '/chords/nova', song(), 'anna')).location);
		const d = await riadok(4, 'anna');
		assert.deepEqual([d.stav, d.piesen?.id, d.clen], ['review', nova, 'anna']);
		assert.equal(xp('anna'), 20);
		await action(app, `/chords/song/${nova}/upravit`, { vymazat: 'on' }, 'anna');
		await action(app, `/chords/nova?zoznam=${encodeURIComponent(K(4))}`, song(), 'boris');
		await action(app, '/chords/nova', song({ title: 'Mimo zoznamu' }), 'anna');
		assert.deepEqual([xp('anna'), xp('boris')], [20, 0]);
	});
	it('a song added from a row is tied to it under any title', async () => {
		const nova = id((await action(app, `/chords/nova?zoznam=${encodeURIComponent(K(7))}`, song({ title: 'Úplne iný názov' }), 'anna')).location);
		assert.equal((await riadok(7)).piesen.id, nova);
		assert.equal(xp('anna'), 20);
	});
	it('+10 for a missing link, not for changing it, nor for one another song has', async () => {
		assert.match(await chyba('odkaz', 4, { odkaz: 'https://example.com' }), /YouTube/);
		assert.match(await chyba('odkaz', 4, { odkaz: yt(6) }), /už má Pieseň 6/);
		await ok('odkaz', 4, { odkaz: yt(41) });
		assert.equal((await riadok(4)).yt, V(41));
		await ok('odkaz', 4, { odkaz: yt(42) }, 'boris');
		await ok('odkaz', 1, { odkaz: yt(43) }, 'boris');
		assert.deepEqual([xp('anna'), xp('boris')], [10, 0]);
	});
	it('+10 for settling a disputed song someone else marked, once', async () => {
		for (const stav of ['plan', 'edge', 'plan']) await ok('stav', 5, { stav });
		for (const stav of ['edge', 'plan']) await ok('stav', 6, { stav }, 'boris');
		assert.deepEqual([xp('anna'), xp('boris')], [10, 0]);
	});
	it('+5 for listening: only after listening, once per song, ten times a day', async () => {
		assert.match(await chyba('verdikt', 1, { verdikt: 'sedi' }), /pusti/);
		await ok('pocuvaj', 1);
		assert.match(await chyba('verdikt', 1, { verdikt: 'sedi' }), /Počúvaj ešte (30|29) s/);
		assert.match(await chyba('verdikt', 1, { verdikt: 'hocico' }), /Vyber/);
		for (let i = 0; i < 2; i++) {
			await ok('pocuvaj', 1);
			vypocul(1, 'anna');
			await ok('verdikt', 1, { verdikt: 'sedi' });
		}
		assert.equal(xp('anna'), 5);
		const d = await riadok(1, 'anna');
		assert.deepEqual([d.mojVerdikt, d.pocuvania], ['sedi', [{ username: 'anna', verdikt: 'sedi', platny: true }]]);
		napln([...katalog(), ...Array.from({ length: 12 }, (_, i) => polozka(100 + i))]);
		for (let n = 100; n < 112; n++) {
			await ok('pocuvaj', n);
			vypocul(n, 'anna');
			await ok('verdikt', n, { verdikt: 'sedi' });
		}
		assert.equal(xp('anna'), 50);
	});
	it('a recording that is another version asks for a better link, a disputed one goes to disputed', async () => {
		for (const [n, verdikt] of [[1, 'ina'], [6, 'sporny']] as const) {
			await ok('pocuvaj', n);
			vypocul(n, 'anna');
			await ok('verdikt', n, { verdikt });
		}
		assert.equal((await riadok(1, 'boris')).nesedi, true);
		assert.equal((await riadok(6)).stav, 'edge');
		await ok('odkaz', 1, { odkaz: yt(44) }, 'boris');
		const d = await riadok(1, 'boris');
		assert.deepEqual([d.nesedi, d.yt], [false, V(44)]);
		assert.equal(xp('boris'), 10);
	});
	it('adds to the XP a person had before, with the level and the week', async () => {
		await ok('stav', 2, { stav: 'done' });
		const { pas } = await strana('anna');
		assert.deepEqual([pas.ja.xp, pas.ja.level, pas.ja.od, pas.ja.po, pas.tyzden.krokov], [115, 2, 100, 225, 1]);
		assert.deepEqual(pas.rebricek, [{ username: 'anna', meno: 'Anna', farba: null, xp: 25 }]);
		assert.deepEqual(pas.clenovia.map((c: { meno: string }) => c.meno), ['Anna', 'Boris', 'Šéf']);
	});
});

describe('what to do next', () => {
	it('offers a check only to who may finish it, with a video', async () => {
		const dalsia = (who: Who) => action(app, '/zoznam', {}, who, 'dalsia');
		assert.equal((await dalsia('anna')).location, '/chords/song/11/kontrola');
		assert.match((await dalsia('boris')).data.chyba, /^Na overenie teraz nič nemáš/);
		await ok('stav', 2, { stav: 'done' });
		assert.equal((await dalsia('anna')).status, 400);
	});
	it('picks a recording nobody has listened to and starts it', async () => {
		const a = await action(app, '/zoznam', {}, 'boris', 'nahodna');
		assert.equal(a.type, 'redirect');
		const key = decodeURIComponent(a.location!.split('?p=')[1]);
		assert.ok([2, 3, 5, 6, 7, 8].map(K).includes(key), key);
		assert.deepEqual(zdb.prepare('SELECT key, username, verdikt FROM pocuvania').all().map((r) => ({ ...r })), [{ key, username: 'boris', verdikt: null }]);
		zdb.exec("DELETE FROM pocuvania; INSERT INTO pocuvania (key, username, zdroj, verdikt, zacate, kedy) SELECT key, 'anna', 'x', 'sedi', 0, '' FROM polozky");
		assert.match((await action(app, '/zoznam', {}, 'boris', 'nahodna')).data.chyba, /už niekto vypočul/);
	});
});

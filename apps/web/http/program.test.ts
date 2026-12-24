// Programmes of a Mass and of worship over HTTP, and where a song fits. Follows lib/server/program.test.ts; the server's
// clock is the real one, so the days here are counted from today.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { type App, type Who, action, pageData, send, startApp } from './harness.ts';

let app: App;
/** The coming Sundays from the calendar of the editor itself, which have a Mass. */
let nedele: { d: string; nazov: string }[] = [];
before(async () => {
	app = await startApp({
		sql: `INSERT INTO users (id, username, name, password_hash, created) VALUES (2, 'anna', 'Anna Malá', '', ''), (3, 'boris', 'Boris', '', '');
		INSERT INTO categories (id, name) VALUES (1, 'Duchovné');
		INSERT INTO songs (id, title, artist, category_id, owner_id, public, needs_review, created, modified, content, lyrics) VALUES
			(10, 'Príď, Pane', 'Zbor', 1, 2, 1, 0, '', '', 'C          G' || char(10) || 'Príď, Pane Ježišu', 'Príď, Pane Ježišu'), (900011, 'Ďakujeme ti', NULL, 1, 2, 1, 0, '', '', 'Ďakujeme ti, Pane', 'Ďakujeme ti, Pane'),
			(12, 'Tajná', NULL, 1, 3, 0, 0, '', '', 'G' || char(10) || 'Tajná pieseň', 'Tajná pieseň'), (13, 'Nová', NULL, 1, 2, 1, 1, '', '', 'D' || char(10) || 'Nová pieseň', 'Nová pieseň');
		INSERT INTO songs_fts (rowid, title, artist, lyrics) SELECT id, title, coalesce(artist, ''), lyrics FROM songs;
		INSERT INTO songbooks (id, name, description, owner_id, public, created, modified, categories, songs)
			VALUES (5, 'Tábor', 'leto', 2, 1, '2026-06-01', '2026-06-01', '1-Ráno', '1-10,');`,
		json: { 'local-songs.json': [{ id: 900011, owner: 'anna', title: 'Ďakujeme ti', content: 'Ďakujeme ti, Pane' }] }
	});
	const { dnes, dni } = await pageData(app, '/manager/novy-program', 'anna');
	nedele = dni.filter((x: { d: string; vecer?: boolean }) => x.d > dnes && !x.vecer && new Date(`${x.d}T12:00:00Z`).getUTCDay() === 0);
});
after(() => app.stop());

const omsa = (o: object = {}) => ({ typ: 'omsa', den: nedele[0].d, druh: 'mladeznicke', dlzka: 60, tema: '', meno: '', polozky: [
	{ miesto: 'vstup', nazov: 'Vstup', druh: 'piesen', id: 10, t: 'Príď, Pane', a: 'Zbor', k: 'D', pk: 'C', min: 4 },
	{ miesto: 'zalm', nazov: 'Žalm', druh: 'text', t: 'Ž 89', a: 'spieva žalmista', min: 2 },
	{ miesto: 'prijimanie', nazov: 'Prijímanie', druh: 'jks', id: -250, t: 'čokoľvek', min: 4 },
	{ miesto: 'pridane1', nazov: 'Modlitba', druh: 'modlitba', modlitba: 'anjel', t: 'čokoľvek', min: 2 },
	{ miesto: 'zaver', nazov: 'Záver', druh: 'piesen', id: 900011, t: 'Ďakujeme ti', k: null, pk: null, min: 4 }
] as Record<string, unknown>[], ...o });
let zbor: number | { meno: string } = { meno: 'Zbor' };
const posli = (x: unknown, who: Who = 'anna', id?: number) =>
	action(app, id ? `/manager/${id}/program` : '/manager/novy-program', { program: JSON.stringify(x), kam: JSON.stringify({ spolocenstvo: who === 'boris' ? { meno: 'Borisovi' } : zbor, miesto: null }) }, who, id ? 'ulozit' : undefined);
const uloz = async (x: unknown, who: Who = 'anna', id?: number) => {
	const a = await posli(x, who, id);
	assert.equal(a.type, 'redirect', JSON.stringify(a.raw));
	if (who === 'anna') zbor = 1;
	return Number(a.location!.match(/^\/manager\/(\d+)$/)![1]);
};
const program = async (id: number, who?: Who) => (await pageData(app, `/manager/${id}`, who)).program;

describe('a programme from the form', () => {
	it('says what is wrong', async () => {
		const zle = async (x: object) => { const a = await posli(omsa(x)); assert.equal(a.status, 400); return a.data.error as string; };
		const { dni } = await pageData(app, '/manager/novy-program', 'anna');
		const piatok = dni.find((x: { nazov: string }) => /^Veľký piatok/.test(x.nazov));
		if (piatok) assert.match(await zle({ den: piatok.d }), /omša neslávi/);
		assert.match(await zle({ den: 'hocikedy' }), /v kalendári nie je/);
		assert.match(await zle({ polozky: [] }), /prázdny/);
		const [prva, , jks] = omsa().polozky;
		assert.match(await zle({ polozky: [prva, prva] }), /neprišiel celý/);
		assert.match(await zle({ polozky: [{ ...prva, id: 12, t: 'Tajná' }] }), /Tajná.*vyber inú/);
		assert.match(await zle({ polozky: [{ ...jks, id: -9999 }] }), /JKS 9999 nepoznám/);
		assert.match((await action(app, '/manager/novy-program', {}, 'anna')).data.error, /neprišiel celý/);
	});
	it('needs a community, and a visitor is sent to sign in', async () => {
		const bez = await action(app, '/manager/novy-program', { program: JSON.stringify(omsa()) }, 'anna');
		assert.match(bez.data.error, /Vyber spoločenstvo/);
		const von = await action(app, '/manager/novy-program', { program: JSON.stringify(omsa()) });
		assert.equal(decodeURIComponent(von.location!), '/prihlasenie?spat=/manager/novy-program');
	});
});

describe('a saved programme', () => {
	let id = 0;
	it('is a songbook with its places as chapters and its keys', async () => {
		id = await uloz(omsa());
		const { book } = await pageData(app, `/manager/${id}`);
		assert.equal(book.name, nedele[0].nazov);
		assert.deepEqual(book.chapters.map((c: any) => [c.name, c.songs.map((s: any) => [s.id, s.key ?? null])]), [['Vstup', [[10, 'D']]], ['Záver', [[900011, null]]]]);
	});
	it('takes the titles of hymns and prayers from the server, the songs as they are now', async () => {
		const p = await program(id);
		assert.deepEqual(p.polozky.map((x: any) => [x.druh, x.t, x.a]).filter((x: any) => x[0] !== 'jks'),
			[['piesen', 'Príď, Pane', 'Zbor'], ['text', 'Ž 89', 'spieva žalmista'], ['modlitba', 'Anjel Pána', undefined], ['piesen', 'Ďakujeme ti', '']]);
		assert.equal(p.polozky[2].a, 'JKS 250');
		assert.notEqual(p.polozky[2].t, 'čokoľvek');
		assert.deepEqual([p.polozky[0].k, p.polozky[0].pk, p.owner, p.den.nazov], ['D', 'C', 'Anna', nedele[0].nazov]);
	});
	it('the editor knows the programmes of the other days, not the one it changes', async () => {
		assert.deepEqual((await pageData(app, `/manager/${id}/program`, 'anna')).minule, []);
		assert.deepEqual((await pageData(app, '/manager/novy-program', 'anna')).minule, [{ id, d: nedele[0].d, piesne: [10, 900011] }]);
	});
	it('is changed only by its community, and a visitor signs in first', async () => {
		assert.equal((await send(app, `/manager/${id}/program`, { who: 'boris' })).status, 403);
		assert.equal((await send(app, `/manager/${id}/program`)).status, 303);
		assert.equal((await send(app, '/manager/5/program', { who: 'anna' })).status, 404);
	});
	it('is not named among the songbooks of a song', async () => {
		const page = await pageData(app, '/chords/song/10');
		assert.ok(JSON.stringify(page).includes('Tábor'));
		assert.ok(!JSON.stringify(page).includes(nedele[0].nazov));
	});
	it('goes to print in its own order with what is between the songs', async () => {
		const t = await pageData(app, `/manager/${id}/tlac?mod=chords`);
		assert.equal(t.chords, true);
		assert.equal(t.keep, true);
		assert.equal(t.polozky.length, 5);
		assert.equal((await pageData(app, '/manager/5/tlac')).polozky, null);
	});
	it('goes to Premietanie line by line: songs, the number of a hymn and the whole prayer', async () => {
		const { kod } = await (await send(app, '/platno', { json: {} })).json() as { kod: string };
		assert.equal((await action(app, '/premietanie', { kod, name: 'Kostol' }, 'anna', 'pridat')).location, `/premietanie/${kod}`);
		const op = (json: unknown) => send(app, `/platno/${kod}/stav`, { json, who: 'anna' });
		assert.equal((await op({ op: 'book', id })).status, 200);
		const songs = async () => ((await (await send(app, `/platno/${kod}/program.json`)).json()) as any).songs;
		const l = await songs(), p = await program(id);
		assert.deepEqual(l.map((s: any) => s.title), p.polozky.filter((x: any) => x.druh !== 'text').map((x: any) => x.t));
		assert.deepEqual(l[1].steps.map((s: any) => s.lines[0]), ['JKS 250']);
		assert.ok(l[2].steps.length > 3 && l[2].steps.every((s: any) => s.lines.length <= 4));
		await op({ op: 'queue', ids: [-250, 900011, -9999, 10] });
		assert.deepEqual((await songs()).map((s: any) => s.id), [-250, 900011, 10]);
		const { books } = await pageData(app, `/premietanie/${kod}`, 'anna');
		const [y, m, d] = nedele[0].d.split('-').map(Number);
		// spread: a row straight from the database has no prototype on Node
		assert.deepEqual(books.map((b: object) => ({ ...b })), [{ id, name: nedele[0].nazov, kedy: `${d}. ${m}. ${y}` }, { id: 5, name: 'Tábor' }]);
	});
	it('changes in place: another day, another song, a name of its own, and the old key goes', async () => {
		const [prva, zalm] = omsa().polozky;
		await uloz(omsa({ den: nedele[1].d, meno: 'Druhá nedeľa', polozky: [{ ...prva, id: 13, t: 'Nová', k: 'D', pk: 'D' }, zalm] }), 'anna', id);
		const p = await program(id);
		assert.deepEqual([p.name, p.den.d, p.polozky.length], ['Druhá nedeľa', nedele[1].d, 2]);
		assert.deepEqual([p.polozky[0].t, p.polozky[0].k, p.polozky[0].naKontrolu, p.polozky[0].pk], ['Nová', 'D', true, undefined]);
	});
	it('says so when a song of it is gone, and is taken off the site by its owner', async () => {
		const druhy = await uloz(omsa({ polozky: [omsa().polozky[4]] }));
		await action(app, '/chords/song/900011/upravit', { vymazat: 'on' }, 'anna');
		const p = (await program(druhy)).polozky[0];
		assert.deepEqual([p.druh, p.t], ['prazdne', 'Pieseň už nie je v spevníku']);
		assert.equal((await action(app, `/manager/${druhy}/program`, {}, 'anna', 'odstranit')).location, '/manager');
		assert.equal((await send(app, `/manager/${druhy}`)).status, 404);
	});
	it('does not give the title of a private song to others', async () => {
		const tajny = await uloz(omsa({ typ: 'vecerne', polozky: [{ ...omsa().polozky[0], id: 12, t: 'Tajná', k: 'G', pk: 'G' }] }), 'boris');
		const p = await program(tajny, 'boris');
		assert.equal(p.polozky[0].t, 'Tajná');
		assert.ok(!JSON.stringify(await pageData(app, `/manager/${tajny}`)).includes('Tajná'));
		const cudzi = (await program(tajny, 'anna')).polozky[0];
		assert.deepEqual([cudzi.druh, cudzi.t], ['prazdne', 'Súkromná pieseň']);
		assert.equal((await send(app, `/manager/${tajny}`, { who: 'boris' })).headers.get('x-partsheet-private'), '1');
	});
	it('stands in the list by its day, the nearest one first', async () => {
		await uloz(omsa({ den: nedele[3].d, polozky: [omsa().polozky[1]] }));
		await uloz(omsa({ den: nedele[2].d, polozky: [omsa().polozky[1]] }));
		const dni = (await pageData(app, '/manager')).programy.filter((x: any) => x.typ === 'omsa').map((x: any) => x.d);
		assert.deepEqual(dni, [nedele[1].d, nedele[2].d, nedele[3].d]);
	});
});

describe('where a song fits', () => {
	const kam = async (id: number, who: Who) => (await pageData(app, `/chords/song/${id}/zaradenie`, who)).piesen;
	it('is guessed until a person says it, and can go back', async () => {
		let z = await kam(10, 'anna');
		assert.deepEqual([z.potvrdene, z.clovek, z.key], [false, false, 'C']);
		const a = await action(app, '/chords/song/10/zaradenie', { ord: '', casti: 'zaver,vstup,hocico,zaver', obdobia: 'advent', temy: 'maria', chvaly: '', zivost: '9', omsa: 'on', poznamka: ' len  v decembri ' }, 'anna', 'ulozit');
		assert.equal(a.location, '/chords/song/10');
		z = await kam(10, 'anna');
		assert.deepEqual([z.ord, z.casti, z.obdobia, z.zivost, z.omsa, z.adoracia, z.poznamka, z.potvrdene, z.clovek], [null, ['zaver', 'vstup'], ['advent'], 3, true, false, 'len v decembri', true, true]);
		assert.equal((await action(app, '/chords/song/10/zaradenie', {}, 'anna', 'navrh')).location, '/chords/song/10');
		z = await kam(10, 'anna');
		assert.deepEqual([z.potvrdene, z.clovek], [false, false]);
	});
	it('is not told of a private song to others', async () => {
		assert.equal((await send(app, '/chords/song/12/zaradenie', { who: 'anna' })).status, 404);
		const z = await kam(12, 'boris');
		assert.deepEqual([z.title, z.sukromna, z.moja], ['Tajná', true, true]);
		assert.equal((await send(app, '/chords/song/10/zaradenie', { who: 'boris' })).status, 403);
	});
});

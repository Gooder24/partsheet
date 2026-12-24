// Every route of apps/web/src/routes that has a +server.ts or a +page.server.ts gets three checks: it works (for whom it is
// for), a signed-out visitor is answered as the route says, and bad input gets its own answer. The routes that the other
// files already test in depth are here too, with the one check each that they do not have.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { type App, action, send, startApp } from './harness.ts';

let app: App;
before(async () => {
	app = await startApp({
		sql: `INSERT INTO categories (id, name) VALUES (1, 'Duchovné');
		INSERT INTO users (id, username, name, password_hash, created, is_admin) VALUES (1, 'sef', 'Šéf', '', '', 1), (2, 'anna', 'Anna', '', '', 0), (3, 'boris', 'Boris', '', '', 0);
		INSERT INTO songs (id, title, artist, category_id, owner_id, public, needs_review, created, modified, content, lyrics, views) VALUES
			(10, 'Prvá', NULL, 1, 2, 1, 0, '', '', 'G C\nla', 'la', 0), (11, 'Súkromná', NULL, 1, 2, 0, 0, '', '', 'G C\nla', 'la', 0);
		INSERT INTO songs_fts (rowid, title, artist, lyrics) SELECT id, title, artist, lyrics FROM songs;
		INSERT INTO songbooks (id, name, description, owner_id, public, created, modified, categories, songs) VALUES (5, 'Tábor', '', 2, 1, '2026-06-01', '2026-06-01', '1-Ráno', '1-10,');`
	});
});
after(() => app.stop());

const login = '/prihlasenie?spat=';
/** GET: the status, and where it goes. */
const get = async (p: string, who?: 'anna') => {
	const res = await send(app, p, who ? { who } : {});
	return { status: res.status, location: res.headers.get('location') };
};

// route, what it answers to its own visitor, to a signed-out one, and to bad input
const table: [string, () => Promise<unknown>, () => Promise<unknown>, () => Promise<unknown>][] = [
	['/ (front)', () => get('/').then((r) => assert.deepEqual(r, { status: 307, location: '/chords' })), () => get('/').then((r) => assert.equal(r.status, 307)), () => get('/?x=1').then((r) => assert.equal(r.status, 307))],
	['/kontrola', () => get('/kontrola', 'anna').then((r) => assert.equal(r.status, 200)), () => get('/kontrola').then((r) => assert.equal(r.location, `${login}%2Fkontrola`)), () => get('/nieco/kontrola').then((r) => assert.equal(r.status, 404))],
	['/library.json', () => get('/library.json', 'anna').then((r) => assert.equal(r.status, 200)), () => get('/library.json').then((r) => assert.equal(r.status, 200)), () => get('/library.json?tempo=nic').then((r) => assert.equal(r.status, 200))],
	['/search.json', () => get('/search.json').then((r) => assert.equal(r.status, 200)), () => get('/search.json').then((r) => assert.equal(r.status, 200)), () => get('/search.json?x').then((r) => assert.equal(r.status, 200))],
	['/spevnik.json', () => get('/spevnik.json').then((r) => assert.equal(r.status, 200)), () => get('/spevnik.json').then((r) => assert.equal(r.status, 200)), () => get('/spevnik.json?id=abc').then((r) => assert.equal(r.status, 200))],
	['/offline.json', () => get('/offline.json', 'anna').then((r) => assert.equal(r.status, 200)), () => get('/offline.json').then((r) => assert.equal(r.status, 200)), () => get('/offline.json?v=nieco').then((r) => assert.equal(r.status, 200))],
	['/manager', () => get('/manager').then((r) => assert.equal(r.status, 200)), () => get('/manager').then((r) => assert.equal(r.status, 200)), () => get('/manager/abc').then((r) => assert.equal(r.status, 404))],
	['/manager/5 (edit list, page)', () => get('/manager/5').then((r) => assert.equal(r.status, 200)), () => get('/manager/5').then((r) => assert.equal(r.status, 200)), () => get('/manager/999').then((r) => assert.equal(r.status, 404))],
	['/manager/5/upravit', () => get('/manager/5/upravit', 'anna').then((r) => assert.equal(r.status, 200)), () => get('/manager/5/upravit').then((r) => assert.match(r.location ?? '', /^\/prihlasenie/)), () => get('/manager/999/upravit').then((r) => assert.equal(r.status, 404))],
	['/manager/5/tlac', () => get('/manager/5/tlac?mod=chords').then((r) => assert.equal(r.status, 200)), () => get('/manager/5/tlac?mod=chords').then((r) => assert.equal(r.status, 200)), () => get('/manager/999/tlac').then((r) => assert.equal(r.status, 404))],
	['/manager/5/program (not a programme: 404)', () => get('/manager/5/program', 'anna').then((r) => assert.equal(r.status, 404)), () => get('/manager/5/program').then((r) => assert.equal(r.status, 404)), () => get('/manager/abc/program').then((r) => assert.equal(r.status, 404))],
	['/manager/novy', () => get('/manager/novy', 'anna').then((r) => assert.equal(r.status, 200)), () => get('/manager/novy').then((r) => assert.match(r.location ?? '', /^\/prihlasenie/)), () => action(app, '/manager/novy', { name: '', chapters: '[]', kam: '{}' }, 'anna').then((r) => assert.equal(r.status, 400))],
	['/manager/novy-program', () => get('/manager/novy-program', 'anna').then((r) => assert.equal(r.status, 200)), () => get('/manager/novy-program').then((r) => assert.match(r.location ?? '', /^\/prihlasenie/)), () => get('/manager/novy-program?x=1', 'anna').then((r) => assert.equal(r.status, 200))],
	['/miesta/:id', () => get('/miesta/999', 'anna').then((r) => assert.equal(r.status, 404)), () => get('/miesta/999').then((r) => assert.equal(r.status, 404)), () => get('/miesta/abc').then((r) => assert.equal(r.status, 404))],
	['/spolocenstva', () => get('/spolocenstva').then((r) => assert.equal(r.status, 200)), () => get('/spolocenstva').then((r) => assert.equal(r.status, 200)), () => action(app, '/spolocenstva', { meno: '' }, 'anna', 'spolocenstvo').then((r) => assert.equal(r.status, 400))],
	['/spolocenstva/:id', () => get('/spolocenstva/1').then((r) => assert.equal(r.status, 404)), () => get('/spolocenstva/1').then((r) => assert.equal(r.status, 404)), () => get('/spolocenstva/abc').then((r) => assert.equal(r.status, 404))],
	['/premietanie', () => get('/premietanie', 'anna').then((r) => assert.equal(r.status, 200)), () => get('/premietanie').then((r) => assert.match(r.location ?? '', /^\/prihlasenie/)), () => action(app, '/premietanie', { kod: 'x', name: '' }, 'anna', 'pridat').then((r) => assert.equal(r.status, 400))],
	['/premietanie/:kod', () => get('/premietanie/ABCDEF', 'anna').then((r) => assert.equal(r.status, 303)), () => get('/premietanie/ABCDEF').then((r) => assert.match(r.location ?? '', /^\/prihlasenie/)), () => get('/premietanie/ABCDEF?x', 'anna').then((r) => assert.equal(r.status, 303))],
	['/pozvanka/:kod', () => get('/pozvanka/ABCDEF', 'anna').then((r) => assert.equal(r.status, 404)), () => get('/pozvanka/ABCDEF').then((r) => assert.equal(r.status, 404)), () => get('/pozvanka/%%%', 'anna').then((r) => assert.equal(r.status, 400))],
	['/platno', () => send(app, '/platno', { method: 'POST', json: {} }).then((r) => assert.equal(r.status, 200)), () => get('/platno').then((r) => assert.equal(r.status, 200)), () => send(app, '/platno', { method: 'GET' }).then((r) => assert.equal(r.status, 200))],
	['/platno/:kod', () => get('/platno/ABCDEF').then((r) => assert.equal(r.status, 200)), () => get('/platno/ABCDEF').then((r) => assert.equal(r.status, 200)), () => get('/platno/%20%20').then((r) => assert.equal(r.status, 200))],
	['/platno/:kod/hudobnik', () => get('/platno/ABCDEF/hudobnik').then((r) => assert.equal(r.location, '/premietanie')), () => get('/platno/ABCDEF/hudobnik').then((r) => assert.equal(r.location, '/premietanie')), () => get('/platno/%20/hudobnik').then((r) => assert.equal(r.location, '/premietanie'))],
	['/platno/:kod/vystup', () => get('/platno/ABCDEF/vystup', 'anna').then((r) => assert.equal(r.status, 200)), () => get('/platno/ABCDEF/vystup').then((r) => assert.equal(r.status, 200)), () => get('/platno/ABCDEF/vystup?pozadie=%00').then((r) => assert.equal(r.status, 200))],
	['/platno/:kod/stav', () => get('/platno/NEEXISTUJE/stav?raz').then((r) => assert.equal(r.status, 404)), () => get('/platno/NEEXISTUJE/stav?raz').then((r) => assert.equal(r.status, 404)), () => get('/platno/NEEXISTUJE/stav?raz').then((r) => assert.equal(r.status, 404))],
	['/platno/:kod/akordy.json', () => get('/platno/ABCDEF/akordy.json').then((r) => assert.equal(r.status, 404)), () => get('/platno/ABCDEF/akordy.json').then((r) => assert.equal(r.status, 404)), () => get('/platno/x/akordy.json').then((r) => assert.equal(r.status, 404))],
	['/platno/:kod/program.json', () => get('/platno/ABCDEF/program.json').then((r) => assert.equal(r.status, 404)), () => get('/platno/ABCDEF/program.json').then((r) => assert.equal(r.status, 404)), () => get('/platno/x/program.json').then((r) => assert.equal(r.status, 404))],
	['/platno/:kod/zasoba.json', () => get('/platno/ABCDEF/zasoba.json').then((r) => assert.equal(r.status, 404)), () => get('/platno/ABCDEF/zasoba.json').then((r) => assert.equal(r.status, 404)), () => get('/platno/x/zasoba.json').then((r) => assert.equal(r.status, 404))],
	['/platno/:kod/manifest.webmanifest', () => get('/platno/ABCDEF/manifest.webmanifest').then((r) => assert.equal(r.status, 404)), () => get('/platno/ABCDEF/manifest.webmanifest').then((r) => assert.equal(r.status, 404)), () => get('/platno/x/manifest.webmanifest').then((r) => assert.equal(r.status, 404))],
	['/platno/:kod/pozadie/:subor', () => get('/platno/ABCDEF/pozadie/x.jpg').then((r) => assert.equal(r.status, 404)), () => get('/platno/ABCDEF/pozadie/x.jpg').then((r) => assert.equal(r.status, 404)), () => get('/platno/ABCDEF/pozadie/..%2Fx').then((r) => assert.equal(r.status, 404))],
	['/nastavenia', () => get('/nastavenia', 'anna').then((r) => assert.equal(r.status, 200)), () => get('/nastavenia').then((r) => assert.equal(r.status, 200)), () => get('/nastavenia?od=nieco').then((r) => assert.equal(r.status, 200))],
	['/odhlasenie', () => get('/odhlasenie', 'anna').then((r) => assert.equal(r.location, '/nastavenia')), () => get('/odhlasenie').then((r) => assert.equal(r.location, '/nastavenia')), () => get('/odhlasenie?x').then((r) => assert.equal(r.location, '/nastavenia'))],
	['/prihlasenie', () => get('/prihlasenie', 'anna').then((r) => assert.equal(r.location, '/')), () => get('/prihlasenie').then((r) => assert.equal(r.status, 200)), () => get('/prihlasenie?spat=https://evil.example').then((r) => assert.equal(r.status, 200))],
	['/zoznam', () => get('/zoznam', 'anna').then((r) => assert.equal(r.status, 200)), () => get('/zoznam').then((r) => assert.equal(r.status, 200)), () => get('/zoznam?strana=9&stav=nic').then((r) => assert.equal(r.status, 200))],
	['/chords/import', () => get('/chords/import', 'anna').then((r) => assert.equal(r.status, 200)), () => get('/chords/import').then((r) => assert.match(r.location ?? '', /^\/prihlasenie/)), () => get('/chords/import?x=1', 'anna').then((r) => assert.equal(r.status, 200))],
	['/chords/nova', () => get('/chords/nova', 'anna').then((r) => assert.equal(r.status, 200)), () => get('/chords/nova').then((r) => assert.match(r.location ?? '', /^\/prihlasenie/)), () => get('/chords/nova?zoznam=%20', 'anna').then((r) => assert.equal(r.status, 200))],
	['/chords/song/:id/slajdy', () => get('/chords/song/10/slajdy', 'anna').then((r) => assert.equal(r.status, 200)), () => get('/chords/song/10/slajdy').then((r) => assert.match(r.location ?? '', /^\/prihlasenie/)), () => get('/chords/song/999/slajdy', 'anna').then((r) => assert.equal(r.status, 404))],
	['/chords/song/:id/zaradenie', () => get('/chords/song/10/zaradenie', 'anna').then((r) => assert.equal(r.status, 200)), () => get('/chords/song/10/zaradenie').then((r) => assert.match(r.location ?? '', /^\/prihlasenie/)), () => get('/chords/song/999/zaradenie', 'anna').then((r) => assert.equal(r.status, 404))],
	['/chords/song/:id/noty', () => get('/chords/song/10/noty', 'anna').then((r) => assert.equal(r.status, 200)), () => get('/chords/song/10/noty').then((r) => assert.match(r.location ?? '', /^\/prihlasenie/)), () => get('/chords/song/999/noty', 'anna').then((r) => assert.equal(r.status, 404))],
	['/chords/song/:id/upravit', () => get('/chords/song/10/upravit', 'anna').then((r) => assert.equal(r.status, 200)), () => get('/chords/song/10/upravit').then((r) => assert.match(r.location ?? '', /^\/prihlasenie/)), () => get('/chords/song/999/upravit', 'anna').then((r) => assert.equal(r.status, 404))],
	['/chords/song/:id (song page)', () => get('/chords/song/10').then((r) => assert.equal(r.status, 200)), () => get('/chords/song/10').then((r) => assert.equal(r.status, 200)), () => get('/chords/song/999').then((r) => assert.equal(r.status, 404))],
	['/chords/song/:id/kontrola', () => get('/chords/song/10/kontrola', 'anna').then((r) => assert.equal(r.status, 200)), () => get('/chords/song/10/kontrola').then((r) => assert.match(r.location ?? '', /^\/prihlasenie/)), () => get('/chords/song/11/kontrola').then((r) => assert.equal(r.status, 404))],
	['/lyrics (a mode page)', () => get('/lyrics', 'anna').then((r) => assert.equal(r.status, 200)), () => get('/lyrics').then((r) => assert.equal(r.status, 200)), () => get('/nieco/x').then((r) => assert.equal(r.status, 404))],
];

describe('every route: it works, a signed-out visitor, bad input', () => {
	for (const [name, works, out, bad] of table) {
		it(name, async () => {
			await works();
			await out();
			await bad();
		});
	}
});

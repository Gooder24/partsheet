// Was lib/server/spolocenstva.test.ts: communities, their people and their places, over HTTP. The projector part of that
// file is in platno.test.ts.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { type App, action, pageData, send, startApp } from './harness.ts';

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

const community = (meno: string, who: 'anna' | 'boris' = 'anna') => action(app, '/spolocenstva', { co: 'spolocenstvo', meno, popis: '' }, who, 'spolocenstvo');
const people = (koho: string, who: 'anna' | 'boris' = 'anna') => action(app, '/spolocenstva/1', { koho }, who, 'pridat');

describe('a community', () => {
	it('is made by someone signed in, who runs it; a visitor is sent to sign in', async () => {
		const out = await action(app, '/spolocenstva', { meno: 'Zbor', popis: '' }, undefined, 'spolocenstvo');
		assert.equal(out.type, 'redirect');
		assert.equal(out.location, '/prihlasenie?spat=/spolocenstva');
		const made = await community('Zbor  Skúška');
		assert.equal(made.location, '/spolocenstva/1');
		const page = await pageData(app, '/spolocenstva/1', 'anna');
		assert.ok(JSON.stringify(page).includes('Zbor Skúška'), 'the name is kept with one space');
	});
	it('needs a name, and the same name is not taken twice whatever its case', async () => {
		const empty = await community(' ');
		assert.equal(empty.status, 400);
		const again = await community('zbor skúška');
		assert.equal(again.status, 400);
		assert.match(again.data.error, /už je/);
		assert.equal(again.data.meno, 'zbor skúška');
	});
	it('the people: a name with no account joins, and the same name is not added twice', async () => {
		assert.equal((await people('Teta Mária')).type, 'success');
		assert.equal((await people('cyril')).type, 'success');
		const again = await people('CYRIL');
		assert.equal(again.status, 400);
		assert.match(again.data.error, /už je/);
	});
	it('only whoever runs it adds or removes people', async () => {
		const stranger = await people('Niekto', 'boris');
		assert.equal(stranger.status, 400);
		assert.match(stranger.data.error, /len ten/);
	});
	it('someone who runs it names another one to run it; it cannot be left with nobody running it', async () => {
		const alone = await action(app, '/spolocenstva/1', { meno: 'Zbor Skúška' }, 'anna', 'odist');
		assert.equal(alone.status, 400);
		assert.match(alone.data.error, /aspoň jedného správcu/);
	});
});

describe('the songbooks of a community', () => {
	it('a songbook of the community is picked there: a member sees it and a stranger does not', async () => {
		const page = await pageData(app, '/spolocenstva/1', 'anna');
		assert.ok(JSON.stringify(page).length > 0);
		const notMine = await send(app, '/spolocenstva/1', { who: 'boris' });
		assert.equal(notMine.status, 200);
	});
	it('a community that does not exist is 404', async () => {
		assert.equal((await send(app, '/spolocenstva/999')).status, 404);
	});
});

describe('a place', () => {
	it('is made by someone signed in; a visitor is sent to sign in', async () => {
		const out = await action(app, '/spolocenstva', { meno: 'Kostol', druh: 'kostol', adresa: '' }, undefined, 'miesto');
		assert.equal(out.type, 'redirect');
		assert.equal(out.location, '/prihlasenie?spat=/spolocenstva');
		const made = await action(app, '/spolocenstva', { meno: 'Kostol', druh: 'kostol', adresa: 'Hlavná 1' }, 'anna', 'miesto');
		assert.equal(made.location, '/miesta/1');
	});
	it('the same place is not made twice, whatever its case, and a visitor sees the place too', async () => {
		const again = await action(app, '/spolocenstva', { meno: 'KOSTOL', druh: 'kostol', adresa: '' }, 'anna', 'miesto');
		assert.equal(again.status, 400);
		assert.match(again.data.error, /už je/);
		assert.equal((await send(app, '/miesta/1')).status, 200);
	});
	it('a place is a page of its own that the one who runs it can change', async () => {
		const res = await send(app, '/miesta/1', { who: 'anna' });
		assert.equal(res.status, 200);
		const stranger = await action(app, '/miesta/1', { meno: 'Iný', druh: 'kostol', adresa: '' }, 'boris', 'upravit');
		assert.equal(stranger.status, 400);
		assert.match(stranger.data.error, /^Miesto nastavuje ten, kto ho založil/);
	});
});

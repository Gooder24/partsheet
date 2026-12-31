import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { dbRows, skusobnaDb } from './skusobna.ts';

const { dir, file } = skusobnaDb(`INSERT INTO users (id, username, name, password_hash, created) VALUES (2, 'Karel', 'Karel Novák', '', ''), (60, 'anna', 'Anna', '', '');`);
const u = await import('./ucty.ts');
const { checkPassword, sessionValue, userOf } = await import('./auth.ts');
const s = await import('./spolocenstva.ts');
const karel = { id: 2, username: 'Karel', name: 'Karel Novák', admin: false };
const ucet = (meno: string) => userOf(sessionValue(meno))!;

describe('an account someone makes themselves', () => {
	it('signs in with its password, also with the name written small', async () => {
		expect(u.zalozUcet('  Janka   Malá ', 'dlhé heslo')).toEqual({ username: 'Janka Malá' });
		expect(u.menoUctu('janka malá')).toBe('Janka Malá');
		expect(await checkPassword('Janka Malá', 'dlhé heslo')).toBe('ok');
		expect(await checkPassword('Janka Malá', 'iné heslo')).toBe('wrong');
		expect(ucet('Janka Malá')).toMatchObject({ name: 'Janka Malá', admin: false });
	});
	it('stays outside the database for the sync, with no password to read in it', () => {
		const f = path.join(dir, 'ucty.json');
		expect(JSON.parse(fs.readFileSync(f, 'utf8'))).toMatchObject([{ id: 1_000_001, username: 'Janka Malá' }]);
		expect(fs.readFileSync(f, 'utf8')).not.toContain('dlhé heslo');
		expect(fs.statSync(f).mode & 0o077).toBe(0);
	});
	it('never takes the name of someone who is here, however it is written', () => {
		for (const meno of ['karel', 'KAREL', 'Karel Novak', 'Anna', 'janka mala']) expect(u.zalozUcet(meno, 'dlhé heslo')).toMatch(/už niekto má/);
		expect(dbRows(file, 'SELECT count(*) AS n FROM users')).toMatchObject([{ n: 3 }]);
	});
	it('needs a name and a password worth it', () => {
		expect(u.zalozUcet('J', 'dlhé heslo')).toMatch(/2 až 40/);
		expect(u.zalozUcet('<b>Jano</b>', 'dlhé heslo')).toMatch(/písmená/);
		expect(u.zalozUcet('Jano', 'krátke')).toMatch(/8 znakov/);
	});
});

describe('what a new account may do', () => {
	it('is new until a community takes it in', () => {
		const janka = ucet('Janka Malá');
		expect(u.jeNovy(janka)).toBe(true);
		expect(u.jeNovy(karel)).toBe(false);
		const id = s.zalozSpolocenstvo(karel, 'Zbor', '') as number;
		s.prijmiPozvanku(s.spolocenstvo(id)!.pozvanka, janka);
		expect(u.jeNovy(janka)).toBe(false);
		s.odist(id, janka);
		expect(u.jeNovy(janka)).toBe(true);
	});
	it('is a visitor where the projector and the choir are, and itself where songs are', () => {
		for (const r of ['/premietanie', '/premietanie/[kod]', '/platno/[kod]/stav', '/miesta/[id=id]', '/spolocenstva', '/manager/novy', '/zoznam', '/biblia.json', '/citania.json', '/[mode=song]/song/[id=id]/slajdy']) expect(u.LEN_CLENOVIA.test(r), r).toBe(true);
		for (const r of ['/', '/[mode=song]', '/[mode=song]/import/beh', '/[mode=song]/nova', '/[mode=song]/song/[id=id]/upravit', '/pozvanka/[kod]', '/nastavenia', '/prihlasenie']) expect(u.LEN_CLENOVIA.test(r), r).toBe(false);
	});
	it('reads only the listed sites, never our own network', () => {
		for (const l of ['https://4334.sk/piesne/davam-vsetko/', 'https://www.brnkni.cz/x', 'https://youtu.be/OcNqw9Xc5sg', 'https://m.youtube.com/watch?v=OcNqw9Xc5sg']) expect(u.overenyOdkaz(l), l).toBe(true);
		for (const l of ['http://127.0.0.1:8767/jobs', 'http://localhost/', 'https://4334.sk:8080/', 'https://4334.sk.example.com/', 'https://4334.sk@10.0.0.1/', 'file:///etc/passwd', 'nič']) expect(u.overenyOdkaz(l), l).toBe(false);
	});
	it('has a limit a day, others have none', () => {
		const janka = ucet('Janka Malá');
		for (let i = 0; i < 20; i++) expect(u.dalsiPokus(janka)).toBe(null);
		expect(u.dalsiPokus(janka)).toMatch(/limit/);
		for (let i = 0; i < 30; i++) expect(u.dalsiPokus(karel)).toBe(null);
	});
});

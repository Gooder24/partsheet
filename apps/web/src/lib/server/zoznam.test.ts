import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { naplnKatalog, otvorZoznam, type Polozka } from './zoznamDb.ts';

// in memory where there is one: hundreds of small saves, each waiting for a busy disk, would take a minute
const dir = fs.mkdtempSync(path.join(fs.existsSync('/dev/shm') ? '/dev/shm' : os.tmpdir(), 'partsheet-zoznam-'));
const file = path.join(dir, 'test.sqlite');
const V = (n: number) => `video${String(n).padStart(6, '0')}`;
const yt = (n: number) => `https://www.youtube.com/watch?v=${V(n)}`;
const S = (n: number) => `spotify${String(n).padStart(15, '0')}`;

const pdb = new DatabaseSync(file);
pdb.exec(fs.readFileSync(new URL('../../../../../scripts/schema.sql', import.meta.url), 'utf8'));
pdb.exec(`INSERT INTO categories (id, name) VALUES (1, 'Duchovné');
	INSERT INTO users (id, username, name, password_hash, created, is_admin) VALUES (1, 'sef', 'Šéf', '', '', 1), (2, 'anna', 'Anna', '', '', 0), (3, 'boris', 'Boris', '', '', 0);
	INSERT INTO user_xp (user_id, special) VALUES (2, 90);`);
process.env.PARTSHEET_DB = file;
const z = await import('./zoznam.ts');
const { saveSong, setChecked } = await import('./edit.ts');
const zdb = otvorZoznam(path.join(dir, 'zoznam.sqlite'));
afterAll(() => { zdb.close(); pdb.close(); fs.rmSync(dir, { recursive: true, force: true }); });

const sef = { id: 1, username: 'sef', name: 'Šéf', admin: true };
const anna = { id: 2, username: 'anna', name: 'Anna', admin: false };
const boris = { id: 3, username: 'boris', name: 'Boris', admin: false };
const polozka = (n: number, o: Partial<Polozka> = {}): Polozka => ({ key: `sp:${S(n)}:${n}`, pozicia: n, title: `Pieseň ${n}`, artist: 'Zbor', spotifyId: S(n), inSpotify: true, ytId: V(n), ...o });
const katalog = () => [
	polozka(1), polozka(2), polozka(3), polozka(4, { ytId: null }), polozka(5, { zaklad: 'edge', poznamka: 'Rap' }), polozka(6, { zaklad: 'plan' }),
	polozka(7, { key: 'yt:' + V(7), pozicia: null, spotifyId: null, inSpotify: false }), polozka(8, { lenClen: true })
];
const K = (n: number) => (n === 7 ? `yt:${V(7)}` : `sp:${S(n)}:${n}`);
const piesne = () => pdb.prepare('SELECT id, title, artist, youtube FROM songs').all() as { id: number; title: string; artist: string | null; youtube: string | null }[];
const napln = (p = katalog()) => naplnKatalog(zdb, p, piesne());
const piesen = (id: number, title: string, o: { public?: number; review?: number; owner?: number; youtube?: string | null } = {}) =>
	pdb.prepare("INSERT INTO songs (id, title, artist, category_id, owner_id, public, needs_review, youtube, created, modified, content, lyrics) VALUES (?, ?, 'Zbor', 1, ?, ?, ?, ?, '', '', 'la', 'la')")
		.run(id, title, o.owner ?? 2, o.public ?? 1, o.review ?? 0, o.youtube ?? null)
	&& pdb.prepare("INSERT INTO songs_fts (rowid, title, artist, lyrics) VALUES (?, ?, 'Zbor', 'la')").run(id, title);
const nova = (title: string, o = {}) => ({ title, artist: 'Zbor', content: 'la la', needsReview: true, public: true, difficulty: null, instruments: [], tags: [], youtube: null, nsfw: false, capo: 0, ...o });
const xp = (u: string) => (zdb.prepare('SELECT COALESCE(sum(body), 0) AS n FROM xp_events WHERE username = ?').get(u) as { n: number }).n;
const stav = (n: number, u: Parameters<typeof z.detail>[0] = sef) => z.detail(u, K(n))?.stav;
const vsetky = (u: Parameters<typeof z.detail>[0], q = '') => z.zoznam(u, z.filterZ(new URLSearchParams(q), u));

beforeEach(() => {
	pdb.exec("BEGIN; DELETE FROM song_tags; DELETE FROM songs; INSERT INTO songs_fts(songs_fts) VALUES('delete-all')");
	fs.rmSync(path.join(dir, 'local-songs.json'), { force: true });
	zdb.exec('BEGIN; DELETE FROM polozky; DELETE FROM rucne; DELETE FROM pocuvania; DELETE FROM xp_events; COMMIT');
	piesen(10, 'Pieseň 1');
	piesen(11, 'Iný názov', { youtube: yt(2), review: 1 });
	piesen(12, 'Pieseň 3', { public: 0, review: 1 });
	pdb.exec('COMMIT');
	napln();
	for (const u of ['sef', 'anna', 'boris']) z.vyberZisky(u);
});

describe('sync', () => {
	it('ties songs by the video or by title and artist, and can run again without changing anything', () => {
		expect([1, 2, 3, 4, 5, 6].map((n) => stav(n))).toEqual(['done', 'review', 'review', 'none', 'edge', 'plan']);
		const pred = zdb.prepare('SELECT * FROM polozky ORDER BY key').all();
		expect(napln()).toMatchObject({ spolu: 8, nove: 0, presunute: 0, skryte: 0, sparovane: 0, vSpevniku: 3 });
		expect(zdb.prepare('SELECT * FROM polozky ORDER BY key').all()).toEqual(pred);
	});
	it('keeps what people changed, also when a song moves in the playlist or leaves it', () => {
		z.priradClena(anna, K(6), 'anna');
		z.zmenPoznamku(anna, K(4), 'Skúsiť v D');
		z.doplnOdkaz(anna, K(4), yt(40));
		expect(xp('anna')).toBe(10);
		const presunuta = katalog().filter((p) => p.pozicia !== 6).map((p) => (p.pozicia === 4 ? { ...p, key: `sp:${S(4)}:99`, pozicia: 99 } : p));
		expect(napln(presunuta)).toMatchObject({ nove: 0, presunute: 1, skryte: 1 });
		expect(z.detail(anna, `sp:${S(4)}:99`)).toMatchObject({ poznamka: 'Skúsiť v D', yt: V(40) });
		expect(z.detail(anna, K(6))).toBeNull();
		napln();
		expect(z.detail(anna, K(6))).toMatchObject({ stav: 'work', clen: 'anna' });
		expect(xp('anna')).toBe(10);
	});
	it('ties a telling title also when the songbook names its author, a short one or one by a known performer never', () => {
		piesen(20, 'Spievam o ňom');
		piesen(21, 'Láska');
		piesen(22, 'Dvíham svoje ruky');
		pdb.exec("UPDATE songs SET artist = 'J. Autor' WHERE id = 20; UPDATE songs SET artist = NULL WHERE id = 21; UPDATE songs SET artist = 'Druhý zbor' WHERE id = 22");
		const bez = { ytId: null };
		napln([polozka(31, { title: 'Spievam o ňom - Live', ...bez }), polozka(32, { title: 'Láska', ...bez }), polozka(33, { title: 'Dvíham svoje ruky', ...bez }), polozka(34, { artist: 'Druhý zbor', ...bez })]);
		expect([31, 32, 33].map((n) => z.detail(sef, K(n))?.piesen?.id ?? null)).toEqual([20, null, null]);
		expect(z.detail(sef, K(33))?.menovci).toEqual([{ id: 22, title: 'Dvíham svoje ruky', artist: 'Druhý zbor' }]);
	});
	it('unties a song that is gone', () => {
		pdb.exec('DELETE FROM songs WHERE id = 10');
		napln();
		expect(stav(1)).toBe('none');
	});
});

describe('who sees what', () => {
	it('a private song is not told to anyone else, its row looks missing', () => {
		expect(z.detail(anna, K(3))).toMatchObject({ stav: 'review', piesen: { id: 12, upravi: true } });
		expect(z.detail(boris, K(3))).toMatchObject({ stav: 'none', piesen: null });
		expect(z.detail(null, K(3))).toMatchObject({ stav: 'none', piesen: null });
		expect(z.naPridanie(boris, K(3))).toMatchObject({ piesen: null, skryta: true });
	});
	it('a row for members is hidden from visitors, and visitors get no names', () => {
		expect(z.detail(null, K(8))).toBeNull();
		expect(vsetky(null).celkom.spolu).toBe(7);
		expect(vsetky(anna).celkom.spolu).toBe(8);
		expect(z.pas(null)).toMatchObject({ ja: null, rebricek: [], clenovia: [] });
		z.priradClena(boris, K(4), 'anna');
		expect(z.detail(anna, K(4))!.clen).toBe('anna');
		expect(z.detail(null, K(4))!.clen).toBeNull();
		expect(JSON.stringify([z.detail(null, K(4)), vsetky(null)])).not.toContain('anna');
	});
});

describe('the list', () => {
	const kluce = (q: string, u = anna) => vsetky(u, q).riadky.map((r) => r.key);
	it('filters by where a song is and counts every state', () => {
		expect(kluce('playlist=sp')).toEqual([K(4)]);
		expect(kluce('playlist=yt')).toEqual([K(7)]);
		expect(kluce('playlist=v')).toEqual([K(1), K(2), K(3)]);
		expect(kluce('playlist=mimo&stav=plan')).toEqual([K(6)]);
		expect(vsetky(anna).pocty).toEqual({ done: 1, review: 2, plan: 1, work: 0, edge: 1, none: 3 });
	});
	it('searches title, artist, note and position', () => {
		expect(kluce('q=%234')).toEqual([K(4)]);
		expect(kluce('q=piesen+rap')).toEqual([K(5)]);
		expect(kluce('q=nic+take')).toEqual([]);
	});
	it('shows mine and free ones, and only to someone signed in', () => {
		z.priradClena(boris, K(4), 'anna');
		expect(kluce('kto=moje')).toEqual([K(4)]);
		expect(kluce('kto=volne')).not.toContain(K(4));
		expect(vsetky(null, 'kto=moje').riadky.length).toBe(7);
	});
});

describe('state and assignment', () => {
	it('taking a song starts the work, letting it go puts it back to the plan', () => {
		expect(z.priradClena(anna, K(6), 'anna')).toBeNull();
		expect(z.detail(anna, K(6))).toMatchObject({ stav: 'work', clen: 'anna' });
		z.priradClena(anna, K(6), '');
		expect(z.detail(anna, K(6))).toMatchObject({ stav: 'plan', clen: null });
		expect(z.priradClena(anna, K(6), 'nikto taky')).toMatch(/nemáme/);
	});
	it('done and review come from the song: only who may edit it changes them', () => {
		expect(z.zmenStav(boris, K(2), 'done', setChecked)).toMatch(/správca/);
		expect(z.zmenStav(anna, K(4), 'done', setChecked)).toMatch(/pridaj pieseň/);
		expect(z.zmenStav(anna, K(1), 'plan', setChecked)).toMatch(/už v spevníku/);
		expect(z.zmenStav(anna, K(2), 'done', setChecked)).toBeNull();
		expect(stav(2)).toBe('done');
		expect(pdb.prepare('SELECT needs_review FROM songs WHERE id = 11').get()).toEqual({ needs_review: 0 });
		expect(JSON.parse(fs.readFileSync(path.join(dir, 'local-songs.json'), 'utf8'))).toMatchObject([{ id: 11, fixed: true }]);
	});
	it('a disputed song can be put back by anyone to the state it has anyway', () => {
		z.zmenStav(anna, K(1), 'edge', setChecked);
		expect(stav(1)).toBe('edge');
		expect(z.zmenStav(boris, K(1), 'done', setChecked)).toBeNull();
		expect(stav(1)).toBe('done');
	});
	it('a wrongly tied song can be untied and tied back', () => {
		z.spoj(anna, K(1), 0);
		napln();
		expect(z.detail(anna, K(1))).toMatchObject({ stav: 'none', piesen: null, menovci: [{ id: 10, title: 'Pieseň 1' }] });
		expect(z.spoj(boris, K(1), 12)).toMatch(/nemáme/);
		expect(z.spoj(anna, K(1), 10)).toBeNull();
		expect(stav(1)).toBe('done');
		expect(xp('anna')).toBe(0);
	});
});

describe('XP', () => {
	it('+25 for a checked song once per person, however often it goes back', () => {
		for (const hotova of [true, false, true, false, true]) setChecked(anna, 11, hotova);
		expect(xp('anna')).toBe(25);
		expect(z.vyberZisky('anna')).toEqual([{ body: 25, popis: 'Pieseň overená s nahrávkou' }]);
		expect(z.vyberZisky('anna')).toEqual([]);
	});
	it('a private draft saved in the editor is not a check', () => {
		saveSong(anna, nova('Pieseň 3', { needsReview: false, public: false, youtube: yt(3) }), 12);
		expect(xp('anna')).toBe(0);
	});
	it('+20 for a song from the list, not again after deleting it, none for a song outside the list', () => {
		z.priradClena(anna, K(4), 'anna');
		const id = saveSong(anna, nova('Pieseň 4'));
		expect(z.detail(anna, K(4))).toMatchObject({ stav: 'review', piesen: { id }, clen: 'anna' });
		expect(xp('anna')).toBe(20);
		pdb.prepare('DELETE FROM songs WHERE id = ?').run(id);
		napln();
		z.zaradPiesen(boris, K(4), saveSong(boris, nova('Pieseň 4')), true);
		saveSong(anna, nova('Mimo zoznamu'));
		expect([xp('anna'), xp('boris')]).toEqual([20, 0]);
	});
	it('a song imported from a row is tied to it under any title, one found there gives nothing', () => {
		z.zaradPiesen(anna, K(7), saveSong(anna, nova('Úplne iný názov')), true);
		expect(xp('anna')).toBe(20);
		z.zaradPiesen(boris, K(6), 10, false);
		expect(z.detail(boris, K(6))).toMatchObject({ piesen: { id: 10 }, stav: 'done' });
		expect(xp('boris')).toBe(0);
	});
	it('+10 for a missing link, not for changing it, nor for one another song has', () => {
		expect(z.doplnOdkaz(anna, K(4), 'https://example.com')).toMatch(/YouTube/);
		expect(z.doplnOdkaz(anna, K(4), yt(6))).toMatch(/už má Pieseň 6/);
		expect(z.doplnOdkaz(anna, K(4), yt(41))).toBeNull();
		z.doplnOdkaz(boris, K(4), yt(42));
		z.doplnOdkaz(boris, K(1), yt(43));
		expect([xp('anna'), xp('boris')]).toEqual([10, 0]);
	});
	it('+10 for settling a disputed song someone else marked, once', () => {
		z.zmenStav(anna, K(5), 'plan', setChecked);
		z.zmenStav(anna, K(5), 'edge', setChecked);
		z.zmenStav(anna, K(5), 'plan', setChecked);
		z.zmenStav(boris, K(6), 'edge', setChecked);
		z.zmenStav(boris, K(6), 'plan', setChecked);
		expect([xp('anna'), xp('boris')]).toEqual([10, 0]);
	});
	it('+5 for listening: only after listening, once per song, ten times a day', () => {
		const o = Date.now() + 31_000;
		expect(z.dajVerdikt(anna, K(1), 'sedi')).toMatch(/pusti/);
		z.zacniPocuvat(anna, K(1));
		expect(z.dajVerdikt(anna, K(1), 'sedi')).toMatch(/Počúvaj ešte 30 s/);
		expect(z.dajVerdikt(anna, K(1), 'sedi', o)).toBeNull();
		z.zacniPocuvat(anna, K(1));
		z.dajVerdikt(anna, K(1), 'sedi', o);
		expect(xp('anna')).toBe(5);
		napln([...katalog(), ...Array.from({ length: 15 }, (_, i) => polozka(100 + i))]);
		for (let n = 100; n < 115; n++) { z.zacniPocuvat(anna, `sp:${S(n)}:${n}`); z.dajVerdikt(anna, `sp:${S(n)}:${n}`, 'sedi', o); }
		expect(xp('anna')).toBe(50);
	});
	it('a recording that is another version asks for a better link, a disputed one goes to disputed', () => {
		const o = Date.now() + 31_000;
		for (const [n, v] of [[1, 'ina'], [6, 'sporny']] as const) { z.zacniPocuvat(anna, K(n)); z.dajVerdikt(anna, K(n), v, o); }
		expect(z.detail(boris, K(1))).toMatchObject({ nesedi: true });
		expect(stav(6)).toBe('edge');
		z.doplnOdkaz(boris, K(1), yt(44));
		expect(z.detail(boris, K(1))).toMatchObject({ nesedi: false, yt: V(44) });
		expect(xp('boris')).toBe(10);
	});
	it('adds to the XP a person had before, with the level and the week', () => {
		setChecked(anna, 11, true);
		expect(z.pas(anna)).toMatchObject({ ja: { xp: 115, level: 2, od: 100, po: 225 }, tyzden: { krokov: 1 }, rebricek: [{ meno: 'Anna', xp: 25, farba: null }] });
	});
});

describe('what to do next', () => {
	it('offers a check only to who may finish it, with a video', () => {
		expect(z.dalsiaNaOverenie(anna)).toBe(11);
		expect(z.dalsiaNaOverenie(boris)).toBeNull();
		setChecked(anna, 11, true);
		expect(z.dalsiaNaOverenie(anna)).toBeNull();
	});
	it('picks a recording nobody has listened to', () => {
		expect(z.nahodnaNaPocuvanie(boris, 0)).toBe(K(2));
		expect(z.nahodnaNaPocuvanie(boris, 0.9999)).toBe(K(8));
	});
});

it('the week starts on Monday at midnight in Bratislava', () => {
	expect(z.zaciatokTyzdna(new Date('2026-12-22T10:00:00Z'))).toBe('2026-12-20T23:00:00.000Z');
	expect(z.zaciatokTyzdna(new Date('2026-12-20T22:30:00Z'))).toBe('2026-12-13T23:00:00.000Z');
	expect(z.zaciatokTyzdna(new Date('2026-07-01T10:00:00Z'))).toBe('2026-06-28T22:00:00.000Z');
});

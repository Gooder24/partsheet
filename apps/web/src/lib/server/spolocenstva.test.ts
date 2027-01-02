import { describe, expect, it, vi } from 'vitest';
import { dbRows, skusobnaDb } from './skusobna.ts';

const { file } = skusobnaDb(`INSERT INTO users (id, username, name, password_hash, created) VALUES (2, 'anna', 'Anna', '', ''), (3, 'boris', 'Boris', '', ''), (4, 'cyril', 'Cyril', '', '');
	INSERT INTO songs (id, title, owner_id, public, needs_review, created, modified, content) VALUES
		(10, 'Prvá', 2, 1, 0, '', '', 'G   C' || char(10) || '1. Slová prvej'), (11, 'Druhá', 2, 1, 0, '', '', '1. Slová druhej'), (12, 'Tretia', 2, 1, 0, '', '', '1. Slová tretej');
	INSERT INTO songbooks (id, name, description, owner_id, public, created, modified, categories, songs) VALUES
		(5, 'Omša', '', 2, 1, '2026-06-01', '2026-06-01', '1-Omša', '1-12,1-10,'), (6, 'Všetky', '', 2, 1, '2026-06-02', '2026-06-02', '', '1-10,1-11,1-12,'), (7, 'Cudzí', '', 3, 1, '2026-06-02', '2026-06-02', '', '1-11,');`);
const s = await import('./spolocenstva.ts');
const p = await import('./premietanie.ts');
const { saveSongbook } = await import('./songbookEdit.ts');
const { saveSongbookKey } = await import('./songbookKeys.ts');
const user = (id: number, username: string) => ({ id, username, name: username, admin: false });
const anna = user(2, 'anna'), boris = user(3, 'boris'), cyril = user(4, 'cyril');
const kam = (k: unknown) => { const f = new FormData(); f.set('kam', JSON.stringify(k)); return f; };
const daj = (u: typeof anna, k: unknown, id: number, stary?: number) => { const c = s.cleanKam(kam(k), u, stary); if (typeof c === 'string') return c; s.ulozKam(u, c, id); return s.kamPatri(id); };

describe('a songbook has a community and maybe a place', () => {
	it('is refused without a community when new, an old one may stay', () => {
		expect(s.cleanKam(kam({ spolocenstvo: null, miesto: null }), anna)).toMatch(/Vyber spoločenstvo/);
		expect(s.cleanKam(new FormData(), anna)).toMatch(/Vyber spoločenstvo/);
		expect(s.cleanKam(kam({ spolocenstvo: null }), anna, 5)).toEqual({ spolocenstvo: null, miesto: null });
	});
	it('makes both on the spot, and without a place it is portable', () => {
		expect(daj(anna, { spolocenstvo: { meno: 'Zbor  Skúška' }, miesto: { meno: 'Kostol', druh: 'kostol' } }, 5, 5)).toEqual({ spolocenstvo: { id: 1, meno: 'Zbor Skúška' }, miesto: { id: 1, meno: 'Kostol' } });
		expect(daj(anna, { spolocenstvo: 1, miesto: null }, 6, 6)).toEqual({ spolocenstvo: { id: 1, meno: 'Zbor Skúška' }, miesto: null });
		// the same name again is the one there is
		expect(s.cleanKam(kam({ spolocenstvo: { meno: 'zbor skúška' } }), anna)).toMatch(/už je/);
		expect(s.cleanKam(kam({ spolocenstvo: 1, miesto: { meno: 'KOSTOL' } }), anna)).toMatch(/už je/);
	});
	it('once it has a community it cannot lose it, and nobody puts one into a community they are not in', () => {
		expect(s.cleanKam(kam({ spolocenstvo: null }), anna, 5)).toMatch(/Vyber spoločenstvo/);
		expect(s.cleanKam(kam({ spolocenstvo: 1 }), boris, 7)).toMatch(/nie si/);
	});
});

describe('people', () => {
	it('join by the link, change the songbooks, and only who runs it removes them', () => {
		expect(s.upraviSpevnik(boris, 2, 5)).toBe(false);
		expect(s.prijmiPozvanku('zle', boris)).toBe(null);
		expect(s.prijmiPozvanku(s.spolocenstvo(1)!.pozvanka, boris)).toBe(1);
		s.prijmiPozvanku(s.spolocenstvo(1)!.pozvanka, boris);
		expect(s.ludia(s.spolocenstvo(1)!).map((c) => c.meno)).toEqual(['Anna', 'Boris']);
		expect(s.upraviSpevnik(boris, 2, 5)).toBe(true);
		expect(s.odstraniSpevnik(boris, 2, 5)).toBe(false);
		expect(s.upraviMiesto(s.miesto(1)!, boris)).toBe(true);
		expect(s.upraviMiesto(s.miesto(1)!, cyril)).toBe(false);
		expect(s.pridajClena(1, boris, 'cyril')).toMatch(/len ten/);
	});
	it('can be in more communities, and be written down without an account', () => {
		expect(s.zalozSpolocenstvo(boris, 'Druhé', '')).toBe(2);
		expect(s.vyber(boris).spolocenstva.map((x) => x.meno)).toEqual(['Druhé', 'Zbor Skúška']);
		expect(s.pridajClena(1, anna, 'Teta Mária')).toBe(null);
		expect(s.pridajClena(1, anna, 'CYRIL')).toBe(null);
		expect(s.pridajClena(1, anna, 'cyril')).toMatch(/už je/);
		expect(s.spolocenstvo(1)!.clenovia).toContainEqual({ id: 4, spravca: false });
		const teta = s.ludia(s.spolocenstvo(1)!).find((c) => c.meno === 'Teta Mária')!;
		expect(s.nastavSpravcu(1, anna, teta.i, teta.meno, true)).toMatch(/nemá účet/);
		expect(s.odoberClena(1, anna, teta.i, 'Niekto iný')).toMatch(/zmenil/);
		expect(s.odoberClena(1, anna, teta.i, teta.meno)).toBe(null);
	});
	it('cannot leave a community without anyone to run it', () => {
		expect(s.odist(1, anna)).toMatch(/aspoň jedného správcu/);
		const b = s.ludia(s.spolocenstvo(1)!).find((c) => c.meno === 'Boris')!;
		expect(s.nastavSpravcu(1, anna, b.i, b.meno, true)).toBe(null);
		expect(s.odist(1, anna)).toBe(null);
		expect(s.prijmiPozvanku(s.spolocenstvo(1)!.pozvanka, anna)).toBe(1);
	});
});

describe('the projector of a place', () => {
	const stav = (kod: string) => p.screenStav(kod)!;
	const pos = (kod: string, song: number, step: number) => p.apply(kod, { op: 'set', pos: { song, step } }, null);
	let kod = '';
	it('is there once, loaded with the newest songbook of the place in its order', () => {
		kod = p.platnoMiesta(1, boris)!;
		expect(p.platnoMiesta(1, anna)).toBe(kod);
		expect(stav(kod)).toMatchObject({ name: 'Kostol', miesto: { id: 1, meno: 'Kostol' }, claimed: true });
		p.apply(kod, { op: 'book', id: 5 }, anna);
		expect(stav(kod)).toMatchObject({ kniha: 5, from: 'Omša', queue: [12, 10], pos: { song: 0, step: -1 } });
	});
	it('belongs to the device that took it last', () => {
		p.apply(kod, { op: 'premietac', id: 'notebook-1', meno: 'notebook' }, null);
		expect(p.apply(kod, { op: 'premietac', id: 'tablet-22', meno: 'iPad' }, null)).toMatchObject({ zariadenie: { id: 'tablet-22', meno: 'iPad' } });
		expect(typeof p.apply(kod, { op: 'premietac', id: '' }, null)).toBe('string');
	});
	it('takes the songbooks of its place and the portable ones of its community without signing in, no other', () => {
		expect(p.zasobaOf(kod)!.knihy.map((k) => [k.name, k.ids])).toEqual([['Všetky', [10, 11, 12]], ['Omša', [12, 10]]]);
		expect(p.zasobaOf(kod)!.piesne[12].steps[0].lines).toEqual(['Slová tretej']);
		expect(p.apply(kod, { op: 'book', id: 6 }, null)).toMatchObject({ kniha: 6 });
		expect(p.apply(kod, { op: 'book', id: 7 }, null)).toBe('Na toto sa treba prihlásiť.');
		expect(p.apply(kod, { op: 'queue', ids: [10] }, null)).toBe('Na toto sa treba prihlásiť.');
	});
	it('follows a saved songbook and stays on the song that is on', () => {
		p.apply(kod, { op: 'book', id: 5 }, anna);
		pos(kod, 1, 0);
		saveSongbook(anna, { name: 'Omša', description: '', chapters: [{ name: 'Omša', songs: [10, 11, 12] }] }, 5);
		p.spevnikZmeneny(5);
		expect(stav(kod)).toMatchObject({ queue: [10, 11, 12], pos: { song: 0, step: 0 } });
		// a program changed by hand is left as it is
		p.apply(kod, { op: 'queue', ids: [11, 10] }, anna);
		p.spevnikZmeneny(5);
		expect(stav(kod)).toMatchObject({ queue: [11, 10], kniha: null });
	});
	it('a move made without a signal finds its song in the new order, and ends when another device took over', () => {
		const [prva, druha] = stav(kod).queue;
		p.apply(kod, { op: 'premietac', id: 'tablet-22', meno: 'iPad' }, null);
		// the tablet had the two songs the other way round
		expect(p.apply(kod, { op: 'set', pos: { song: 0, step: 1 }, co: { id: druha, n: 0, z: 1 }, od: 'tablet-22' }, null)).toMatchObject({ pos: { song: 1, step: 1 } });
		// its song is not in the program any more: the plátno stays where it is
		expect(p.apply(kod, { op: 'set', pos: { song: 0, step: 0 }, co: { id: 987654, n: 0, z: 1 }, od: 'tablet-22' }, null)).toMatchObject({ pos: { song: 1, step: 1 } });
		p.apply(kod, { op: 'premietac', id: 'notebook-1', meno: 'notebook' }, null);
		expect(p.apply(kod, { op: 'set', pos: { song: 0, step: 0 }, co: { id: prva, n: 0, z: 1 }, od: 'tablet-22' }, null)).toMatchObject({ pos: { song: 1, step: 1 } });
		expect(p.apply(kod, { op: 'book', id: 5, od: 'tablet-22' }, null)).toMatchObject({ pos: { song: 1, step: 1 } });
		// it was turned on an hour ago without a signal, the notebook after it; pressed again now it takes the place back
		expect(p.apply(kod, { op: 'premietac', id: 'tablet-22', meno: 'iPad', pred: 3_600_000 }, null)).toMatchObject({ zariadenie: { id: 'notebook-1' } });
		expect(p.apply(kod, { op: 'premietac', id: 'tablet-22', meno: 'iPad', pred: 0 }, null)).toMatchObject({ zariadenie: { id: 'tablet-22' } });
		// the controller has no device of its own and moves it as before
		expect(p.apply(kod, { op: 'set', pos: { song: 0, step: 0 }, co: { id: prva, n: 0, z: 1 } }, null)).toMatchObject({ pos: { song: 0, step: 0 } });
	});
	it('gives the musicians the chords in the key of the songbook', () => {
		saveSongbookKey(5, 10, 'A');
		p.apply(kod, { op: 'book', id: 5 }, anna);
		const a = p.akordyOf(kod)!.songs.find((x) => x.id === 10)!;
		expect(a.key).toBe('A');
		expect(a.content).toMatch(/^A\s+D\n1\. Slová prvej$/);
	});
	it('a key saved in the songbook changes the number the musicians ask for the chords by', async () => {
		const { actions } = await import('../../routes/[mode=song]/song/[id=id]/+page.server.ts');
		const pred = p.akordyOf(kod)!, body = new FormData();
		body.set('spevnik', '5');
		body.set('steps', '5');
		const request = new Request('http://x/', { method: 'POST', body });
		expect(await actions.tonina({ params: { id: 10, mode: 'chords' }, request, locals: { user: anna } } as unknown as Parameters<typeof actions.tonina>[0])).toEqual({ key: 'C' });
		const po = p.akordyOf(kod)!;
		expect(po.songs.find((x) => x.id === 10)!.key).toBe('C');
		expect(po.ton).not.toBe(pred.ton);
		expect(stav(kod)).toMatchObject({ prog: pred.prog, ton: po.ton });
	});
	it('has an address for the musicians that follows and moves nothing', () => {
		const hra = stav(kod).hra!;
		expect(hra).toMatch(/^[a-z2-9]{10}$/);
		expect(stav(kod).hra).toBe(hra);
		expect(stav(hra)).toMatchObject({ name: 'Kostol', queue: stav(kod).queue });
		expect(p.akordyOf(hra)).toEqual(p.akordyOf(kod));
		expect(p.programOf(hra)).toEqual(p.programOf(kod));
		expect(p.cleanCode(hra)).toBe(null);
		for (const op of [{ op: 'set', pos: { song: 0, step: 0 } }, { op: 'set', blank: true }, { op: 'book', id: 5 }, { op: 'premietac', id: 'cudzi-mobil', meno: 'mobil' }]) expect(p.apply(hra, op, anna)).toBe('Také plátno nie je.');
		expect(p.zasobaOf(hra)).toBe(null);
		// it hears of a move and is never counted as a screen, whatever it says it is
		const videl: number[] = [];
		const off = p.subscribe(hra, 'platno', (x) => { videl.push(x.pos.step); })!;
		pos(kod, 0, 0);
		expect(videl.at(-1)).toBe(0);
		expect(stav(kod).outputs).toBe(0);
		off();
	});
	it('is announced while its screen is on and moves; to everyone only with public songs', () => {
		const hra = stav(kod).hra!;
		expect(p.terazSaPremieta(null)).toEqual([]);
		const off = p.subscribe(kod, 'platno', () => {})!;
		expect(p.terazSaPremieta(null)).toEqual([{ hra, name: 'Kostol', from: 'Omša' }]);
		dbRows(file, 'UPDATE songs SET public = 0 WHERE id = 11');
		expect(p.terazSaPremieta(null)).toEqual([]);
		expect(p.terazSaPremieta(cyril)).toHaveLength(1);
		dbRows(file, 'UPDATE songs SET public = 1 WHERE id = 11');
		vi.useFakeTimers({ now: Date.now() + 4 * 3_600_000 });
		expect(p.terazSaPremieta(cyril)).toEqual([]);
		vi.useRealTimers();
		off();
	});
	it('takes over a waiting screen, and is not let go from the controller', () => {
		const caka = p.newScreen();
		let presun = '';
		p.subscribe(caka, 'platno', (x) => { presun = x.presun ?? presun; });
		expect(p.dajMiestu(caka, 1, boris)).toBe(null);
		expect(presun).toBe(kod);
		expect(p.screenStav(caka)).toBe(null);
		expect(p.dajMiestu(kod, 1, boris)).toMatch(/nečaká/);
		expect(p.removeScreen(kod, boris)).toBe(false);
		expect(p.screensOf(boris)).toEqual([]);
	});
	it('goes with the place, whose songbooks are portable then', () => {
		expect(s.zrusMiesto(1, boris)).toMatch(/len ten/);
		expect(s.zrusMiesto(1, anna)).toBe(null);
		p.miestoZmenene(kod, null);
		expect(p.screenStav(kod)).toBe(null);
		expect(s.kamPatri(5)).toEqual({ spolocenstvo: { id: 1, meno: 'Zbor Skúška' }, miesto: null });
		expect(s.zrusSpolocenstvo(1, boris)).toBe(null);
		expect(s.kamPatri(5)).toBe(null);
	});
});

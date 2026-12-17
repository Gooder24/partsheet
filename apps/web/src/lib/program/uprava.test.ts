import { describe, expect, it } from 'vitest';
import { den } from '#lib/server/kalendar.ts';
import type { Jks, Piesen, Zadanie } from './typy.ts';
import type { Kniha } from './navrh.ts';
import { BEZ_ZMENY, dalsia, najdiPiesen, otvor, podrz, riadky, type Uprava } from './uprava.ts';
import jks from './jks.json' with { type: 'json' };

const piesen = (id: number, x: Partial<Piesen> = {}): Piesen => ({
	id, title: `Pieseň ${id}`, artist: 'Zbor', key: 'G', ord: null, casti: ['vstup', 'prijimanie', 'zaver'], obdobia: [], temy: ['laska'], chvaly: ['chvala', 'otvorenie', 'poklona', 'odovzdanie'], zivost: 3,
	omsa: true, adoracia: true, liturgicka: false, poznamka: '', potvrdene: true, naKontrolu: false, zaciatok: `Prvý riadok ${id}`, aleluja: false, dvojniky: [], ...x
});
const kniha: Kniha = {
	piesne: [...Array.from({ length: 24 }, (_, i) => piesen(i + 1, { key: ['G', 'C#', 'F', 'D'][i % 4] })), piesen(50, { title: 'Tichá noc', obdobia: ['vianoce'] }), piesen(51, { title: 'Moja súkromná', sukromna: true }), piesen(52, { title: 'Lyžička', omsa: false, poznamka: 'hravá pieseň' })],
	jks: jks as Jks[], minule: []
};
const omsa: Zadanie = { typ: 'omsa', den: den('2026-12-20')!, druh: 'mladeznicke', dlzka: 60, tema: '' };
const chvaly: Zadanie = { typ: 'vecerne', den: den('2027-01-17')!, druh: 'mladeznicke', dlzka: 90, tema: '' };
const s = (x: Partial<Uprava>): Uprava => ({ ...BEZ_ZMENY, ...x });
const miesto = (l: ReturnType<typeof riadky>, m: string) => l.find((x) => x.miesto === m)!;

describe('changing a proposal', () => {
	it('warns about a song the day forbids and keeps it', () => {
		const l = riadky(kniha, omsa, s({ rucne: new Map([['vstup', { id: 50 }], ['zaver', { id: 52 }]]) }));
		expect(miesto(l, 'vstup')).toMatchObject({ t: 'Tichá noc', varovanie: 'Pozor: patrí do iného obdobia (vianočná).' });
		expect(miesto(l, 'zaver').varovanie).toBe('Pozor: do kostola sa nehodí: hravá pieseň.');
	});
	it('never proposes a private song, and says so when it is picked', () => {
		for (const m of ['vstup', 'prijimanie', 'zaver']) expect(miesto(riadky(kniha, omsa, BEZ_ZMENY), m).id).not.toBe(51);
		expect(miesto(riadky(kniha, omsa, s({ rucne: new Map([['vstup', { id: 51 }]]) })), 'vstup').varovanie).toBe('Pozor: je súkromná, ostatní ju v programe neuvidia.');
	});
	it('goes round the songs for a place and never back to the one that is there', () => {
		let u: Uprava = BEZ_ZMENY;
		const boli = new Set<number>();
		for (let i = 0; i < 12; i++) {
			const l = riadky(kniha, omsa, u), v = dalsia(kniha, omsa, l, 'vstup')!;
			expect(v.id).not.toBe(miesto(l, 'vstup').id);
			boli.add(v.id);
			u = s({ rucne: new Map([['vstup', v]]) });
		}
		expect(boli.size).toBeGreaterThan(8);
		expect(dalsia(kniha, omsa, riadky(kniha, omsa, BEZ_ZMENY), 'zalm')).toBeNull();
	});
	for (const [z, m] of [[omsa, 'prijimanie'], [chvaly, 'chvala']] as const) it(`changes one place and leaves the others as they are: ${z.typ}`, () => {
		const ine = (l: ReturnType<typeof riadky>) => l.filter((x) => x.miesto !== m).map((x) => [x.miesto, x.id]);
		let u: Uprava = BEZ_ZMENY, l = riadky(kniha, z, u);
		const pred = ine(l);
		for (let i = 0; i < 12; i++) {
			u = podrz({ ...u, rucne: new Map([[m, dalsia(kniha, z, l, m)!]]) }, l);
			l = riadky(kniha, z, u);
			expect(ine(l)).toEqual(pred);
		}
	});
	it('finds another song only for the place whose song a person took elsewhere', () => {
		const pred = riadky(kniha, omsa, BEZ_ZMENY), id = miesto(pred, 'prijimanie').id!;
		const l = riadky(kniha, omsa, podrz(s({ rucne: new Map([['vstup', { id }]]) }), pred));
		expect(l.flatMap((x, i) => (x.id === pred[i].id ? [] : [x.miesto]))).toEqual(['vstup', 'prijimanie']);
		expect(new Set(l.flatMap((x) => x.id ?? [])).size).toBe(l.filter((x) => x.id).length);
	});
	it('puts the same song back with a place that was left out', () => {
		const pred = riadky(kniha, omsa, BEZ_ZMENY), bez = podrz(s({ vynechane: new Set(['vstup']) }), pred), l = riadky(kniha, omsa, bez);
		expect(l.map((x) => x.id)).toEqual(pred.slice(1).map((x) => x.id));
		expect(riadky(kniha, omsa, podrz({ ...bez, vynechane: new Set() }, l)).map((x) => x.id)).toEqual(pred.map((x) => x.id));
	});
	it('adds a prayer and a song where they were put', () => {
		const l = riadky(kniha, omsa, s({ pridane: [{ miesto: 'pridane1', po: 'vstup', modlitba: 'duch' }, { miesto: 'pridane2', po: 'pridane1', id: -250 }, { miesto: 'pridane3', po: '', id: 3 }, { miesto: 'pridane4', po: 'nikde', id: 4 }] })).map((x) => x.miesto);
		expect(l.slice(0, 4)).toEqual(['pridane3', 'vstup', 'pridane1', 'pridane2']);
		expect(l.at(-1)).toBe('pridane4');
	});
});

describe('the picker', () => {
	const l = riadky(kniha, omsa, BEZ_ZMENY);
	it('finds a hymn by its number and a song by its title', () => {
		expect(najdiPiesen(kniha, omsa, l, 'vstup', '250')[0].k).toMatchObject({ druh: 'jks', id: -250 });
		expect(najdiPiesen(kniha, omsa, l, 'vstup', 'JKS 250')[0].k.id).toBe(-250);
		expect(najdiPiesen(kniha, omsa, l, 'vstup', 'ticha')[0]).toMatchObject({ k: { id: 50 }, preco: 'patrí do iného obdobia (vianočná)', zle: true });
	});
	it('says a song is already in the programme', () => {
		const vstup = miesto(l, 'vstup');
		expect(najdiPiesen(kniha, omsa, l, 'zaver', vstup.t).find((x) => x.k.id === vstup.id)).toMatchObject({ preco: 'už je v programe', zle: true });
	});
	it('offers the best ones before anything is typed', () => {
		expect(najdiPiesen(kniha, omsa, l, 'prijimanie', '').length).toBeGreaterThan(3);
		expect(najdiPiesen(kniha, omsa, l, null, '')).toEqual([]);
	});
});

describe('a saved programme opened again', () => {
	for (const z of [omsa, chvaly]) it(`is the same: ${z.typ}`, () => {
		const pred = riadky(kniha, z, s({ rucne: new Map(z.typ === 'omsa' ? [['zaver', { id: 7 }]] : [['chvala', { id: 1 }], ['chvala2', { id: 2 }]]), vynechane: new Set([z.typ === 'omsa' ? 'podakovanie' : 'ticho1']), pridane: [{ miesto: 'pridane1', po: z.typ === 'omsa' ? 'zalm' : 'slovo', modlitba: 'otcenas' }] }));
		const potom = riadky(kniha, z, otvor(kniha, z, pred));
		const co = (l: typeof pred) => l.map(({ miesto, nazov, druh, id, t, k }) => ({ miesto, nazov, druh, id, t, k }));
		expect(co(potom)).toEqual(co(pred));
		// C# right after G is played in C
		if (z.typ !== 'omsa') expect(miesto(pred, 'chvala2')).toMatchObject({ k: 'C', pk: 'C#' });
	});
	it('keeps a key someone set on the song page', () => {
		const pred = riadky(kniha, chvaly, BEZ_ZMENY), i = pred.findIndex((x) => x.miesto === 'chvala');
		pred[i] = { ...pred[i], pk: pred[i].pk ?? pred[i].k, k: 'A' };
		const u = otvor(kniha, chvaly, pred);
		expect(miesto(riadky(kniha, chvaly, u), 'chvala')).toMatchObject({ k: 'A' });
	});
	it('keeps a song this person cannot see', () => {
		const pred = riadky(kniha, omsa, BEZ_ZMENY).map((x) => (x.miesto === 'vstup' ? { ...x, id: 999, t: 'Cudzia súkromná', a: 'Niekto' } : x));
		expect(miesto(riadky(kniha, omsa, otvor(kniha, omsa, pred), pred), 'vstup')).toMatchObject({ id: 999, t: 'Cudzia súkromná' });
	});
});

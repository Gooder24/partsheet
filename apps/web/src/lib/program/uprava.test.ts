import { describe, expect, it } from 'vitest';
import { den } from '#lib/server/kalendar.ts';
import { odSady, sady, type VyberCitania } from '#lib/biblia/citania.ts';
import type { Jks, Piesen, Zadanie } from './typy.ts';
import { citajCas, denSlavenia, kedyJe, textyNa } from './den.ts';
import { autoriOrd, type Kniha } from './navrh.ts';
import { BEZ_ZMENY, bezCitani, daj, dajObsah, dalsia, kdeJe, najdiPiesen, nanovo, otvor, podrz, presun, pridaj, riadky, temyCitani, type Uprava } from './uprava.ts';
import jks from './jks.json' with { type: 'json' };

const piesen = (id: number, x: Partial<Piesen> = {}): Piesen => ({
	id, title: `Pieseň ${id}`, artist: 'Zbor', key: 'G', ord: null, casti: ['vstup', 'prijimanie', 'zaver'], obdobia: [], temy: ['laska'], chvaly: ['chvala', 'otvorenie', 'poklona', 'odovzdanie'], zivost: 3,
	adoracia: true, poznamka: '', potvrdene: true, naKontrolu: false, zaciatok: `Prvý riadok ${id}`, aleluja: false, dvojniky: [], ...x
});
const kniha: Kniha = {
	piesne: [...Array.from({ length: 24 }, (_, i) => piesen(i + 1, { key: ['G', 'C#', 'F', 'D'][i % 4] })), piesen(50, { title: 'Tichá noc', obdobia: ['vianoce'] }), piesen(51, { title: 'Moja súkromná', sukromna: true }), piesen(52, { title: 'Lyžička', casti: [], chvaly: [], adoracia: false, poznamka: 'hravá pieseň' })],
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
	it('keeps the song of a place left out for the time it comes back', () => {
		const pred = riadky(kniha, omsa, BEZ_ZMENY), id = miesto(pred, 'prijimanie').id!;
		const bez = podrz(s({ rucne: new Map([['prijimanie', { id }]]), vynechane: new Set(['prijimanie']) }), pred), l = riadky(kniha, omsa, bez);
		const ine = podrz(daj(kniha, bez, 'vstup', miesto(l, 'prijimanie2').id!), l), po = riadky(kniha, omsa, ine);
		expect(po.some((x) => x.id === id)).toBe(false);
		const spat = riadky(kniha, omsa, podrz({ ...ine, vynechane: new Set() }, po));
		expect(spat.filter((x) => x.miesto !== 'prijimanie').map((x) => x.id)).toEqual(po.map((x) => x.id));
		expect(miesto(spat, 'prijimanie').id).toBe(id);
	});
	describe('a song picked for another place moves there', () => {
		const raz = (l: ReturnType<typeof riadky>) => expect(new Set(l.flatMap((x) => x.id ?? [])).size).toBe(l.filter((x) => x.id).length);
		const navrh = riadky(kniha, omsa, BEZ_ZMENY), otvorena = otvor(kniha, omsa, navrh), id = miesto(navrh, 'podakovanie').id!;
		const zmeny = (l: ReturnType<typeof riadky>) => l.flatMap((x) => (x.id === navrh.find((y) => y.miesto === x.miesto)?.id ? [] : [x.miesto]));
		it('in a saved programme', () => {
			const l = riadky(kniha, omsa, podrz(daj(kniha, otvorena, 'vstup', id), navrh), navrh);
			expect(miesto(l, 'vstup').id).toBe(id);
			expect(zmeny(l)).toEqual(['vstup', 'podakovanie']);
			raz(l);
		});
		it('from a place that was left out, which comes back with another one', () => {
			const bez = { ...otvorena, vynechane: new Set(['podakovanie']) };
			const l = riadky(kniha, omsa, { ...daj(kniha, bez, 'vstup', id), vynechane: new Set() }, navrh);
			expect(miesto(l, 'vstup').id).toBe(id);
			raz(l);
		});
		it('also from the Ordinary', () => {
			const kyrie: Kniha = { ...kniha, piesne: [...kniha.piesne, piesen(60, { ord: 'kyrie', casti: [] }), piesen(61, { ord: 'kyrie', casti: [] })] };
			const pred = riadky(kyrie, omsa, BEZ_ZMENY), k = miesto(pred, 'kyrie').id!, l = riadky(kyrie, omsa, podrz(daj(kyrie, BEZ_ZMENY, 'vstup', k), pred));
			expect([miesto(l, 'vstup').id, miesto(l, 'kyrie').id]).toEqual([k, k === 60 ? 61 : 60]);
		});
		it('as another version of the same song', () => {
			const dve: Kniha = { ...kniha, piesne: kniha.piesne.map((p) => (p.id === 1 ? { ...p, dvojniky: [2] } : p.id === 2 ? { ...p, dvojniky: [1] } : p)) };
			const l = riadky(dve, omsa, daj(dve, s({ rucne: new Map([['vstup', { id: 1 }]]) }), 'zaver', 2));
			expect(miesto(l, 'zaver').id).toBe(2);
			expect(l.some((x) => x.id === 1)).toBe(false);
		});
		it('to an added line and from one', () => {
			const u = pridaj(kniha, pridaj(kniha, otvorena, { miesto: 'pridane1', po: 'vstup', id }), { miesto: 'pridane2', po: 'pridane1', modlitba: 'duch' }), l = riadky(kniha, omsa, u, navrh);
			expect(l.slice(0, 3).map((x) => [x.miesto, x.id])).toEqual([['vstup', navrh[0].id], ['pridane1', id], ['pridane2', undefined]]);
			raz(l);
			expect(kdeJe(kniha, l, id, 'zaver')?.miesto).toBe('pridane1');
			const spat = riadky(kniha, omsa, daj(kniha, u, 'zaver', id), navrh);
			expect(spat.slice(0, 2).map((x) => x.miesto)).toEqual(['vstup', 'pridane2']);
			expect(miesto(spat, 'zaver').id).toBe(id);
			raz(spat);
		});
		it('and an added line can get another one', () => {
			const l = riadky(kniha, omsa, daj(kniha, pridaj(kniha, otvorena, { miesto: 'pridane1', po: 'vstup', id }), 'pridane1', -250), navrh);
			expect(miesto(l, 'pridane1').id).toBe(-250);
		});
	});
	it('puts the same song back with a place that was left out', () => {
		const pred = riadky(kniha, omsa, BEZ_ZMENY), bez = podrz(s({ vynechane: new Set(['vstup']) }), pred), l = riadky(kniha, omsa, bez);
		expect(l.map((x) => x.id)).toEqual(pred.slice(1).map((x) => x.id));
		expect(riadky(kniha, omsa, podrz({ ...bez, vynechane: new Set() }, l)).map((x) => x.id)).toEqual(pred.map((x) => x.id));
	});
	it('keeps a line added under an added line once and under it when the row above them is gone', () => {
		const turice: Zadanie = { ...omsa, den: den('2027-05-16')! }, raz = (l: ReturnType<typeof riadky>) => expect(new Set(l.map((x) => x.miesto)).size).toBe(l.length);
		const u = pridaj(kniha, pridaj(kniha, BEZ_ZMENY, { miesto: 'pridane1', po: 'kredo', id: -250 }), { miesto: 'pridane2', po: 'pridane1', id: -236 });
		expect(riadky(kniha, turice, u).map((x) => x.miesto).join(' ')).toContain('kredo pridane1 pridane2 obetovanie');
		const vsedny = riadky(kniha, { ...turice, den: den('2026-12-21')! }, u);
		raz(vsedny);
		expect(vsedny.slice(-3).map((x) => x.miesto)).toEqual(['zaver', 'pridane1', 'pridane2']);
		// worship cut to half an hour loses the place the lines were added under
		const v = pridaj(kniha, pridaj(kniha, BEZ_ZMENY, { miesto: 'pridane1', po: 'vdaka', id: 3 }), { miesto: 'pridane2', po: 'pridane1', modlitba: 'duch' });
		expect(riadky(kniha, chvaly, v).map((x) => x.miesto).join(' ')).toContain('vdaka pridane1 pridane2');
		const kratke = riadky(kniha, { ...chvaly, dlzka: 30 }, v);
		raz(kratke);
		expect(kratke.some((x) => x.miesto === 'vdaka')).toBe(false);
		expect(kratke.slice(-2).map((x) => x.miesto)).toEqual(['pridane1', 'pridane2']);
		// a line added under one whose row was gone already
		const neskor = riadky(kniha, { ...chvaly, dlzka: 30 }, pridaj(kniha, pridaj(kniha, v, { miesto: 'pridane3', po: 'pridane2', id: 4 }), { miesto: 'pridane4', po: 'pridane1', id: 5 }));
		raz(neskor);
		expect(neskor.slice(-4).map((x) => x.miesto)).toEqual(['pridane1', 'pridane4', 'pridane2', 'pridane3']);
	});
	it('does not propose the antiphon of Mary a person gave to another place', () => {
		const l = riadky(kniha, chvaly, BEZ_ZMENY);
		expect(miesto(l, 'maria').id).toBe(-308);
		const inde = riadky(kniha, chvaly, podrz(daj(kniha, BEZ_ZMENY, 'otvorenie', -308), l));
		expect(miesto(inde, 'otvorenie').id).toBe(-308);
		expect(miesto(inde, 'maria').id).toBeUndefined();
		expect(dalsia(kniha, chvaly, inde, 'maria')).toBeNull();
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

describe('what is read and answered', () => {
	const c = (i: number, co: VyberCitania['co'], odkaz: string, x: Partial<VyberCitania> = {}): VyberCitania => ({ i, co, odkaz, veta: `o čom ${i}`, zaciatok: 'Začiatok', sekcia: 'Deň', ...x });
	const citania = [c(0, 'citanie', 'Iz 1, 1'), c(1, 'zalm', 'Ž 23'), c(2, 'citanie', 'Rim 1, 1'), c(3, 'evanjelium', 'Mt 1, 18-24'), c(4, 'evanjelium', 'Mt 1, 18', { alebo: true })];
	const cela: Zadanie = { ...omsa, texty: true, biblia: true, citania }, adoracia: Zadanie = { ...cela, typ: 'adoracia', texty: false, dlzka: 60 };
	it('a whole Mass has every part in its order', () => {
		const l = riadky(kniha, cela, BEZ_ZMENY);
		expect(l.map((x) => x.miesto).join(' ')).toBe('vstup uvod kyrie citanie1 zalm citanie2 aleluja evanjelium kredo prosby obetovanie dary prefacia svaty tajomstvo otcenas baranok hoden prijimanie prijimanie2 podakovanie rozchod zaver');
		expect(['citanie1', 'zalm', 'citanie2', 'evanjelium'].map((m) => miesto(l, m).odkaz)).toEqual(['c:2026-12-20:0', 'c:2026-12-20:1', 'c:2026-12-20:2', 'c:2026-12-20:3']);
		expect(miesto(l, 'zalm').a).toBe('Začiatok');
		expect(miesto(l, 'prosby').text).toContain('R.: Prosíme ťa, vyslyš nás.');
		expect(riadky(kniha, omsa, BEZ_ZMENY).some((x) => x.druh === 'slovo' || x.druh === 'vlastny')).toBe(false);
	});
	it('without the readings the same places come from the Bible, without the Bible only where they are', () => {
		const e = (z: Zadanie) => miesto(riadky(kniha, z, BEZ_ZMENY), 'evanjelium');
		expect(e({ ...cela, citania: undefined })).toMatchObject({ druh: 'slovo', odkaz: expect.stringMatching(/^m:(Mt|Lk) 1, /) });
		expect(e({ ...cela, citania: undefined, biblia: false }).druh).toBe('text');
	});
	it('adoration has the psalm, the Gospel, a reflection and a decade', () => {
		const l = riadky(kniha, adoracia, BEZ_ZMENY).map((x) => x.miesto);
		for (const m of ['zalm', 'slovo', 'zamyslenie', 'desiatok']) expect(l).toContain(m);
		expect(miesto(riadky(kniha, adoracia, BEZ_ZMENY), 'slovo').odkaz).toBe('a:2026-12-20:3');
	});
	it('opened again is the same, and only what a person changed stays on another day', () => {
		let u = dajObsah(BEZ_ZMENY, 'evanjelium', { odkaz: 'c:2026-12-20:4', t: 'Mt 1, 18', a: '', min: 3 });
		u = dajObsah(u, 'prosby', { t: 'Prosby', text: 'K.: Naše.\nR.: Prosíme.', min: 3 });
		u = dajObsah(u, 'tajomstvo', { modlitba: 'tajomstvo2' });
		u = pridaj(kniha, pridaj(kniha, u, { miesto: 'pridane1', po: 'podakovanie', odkaz: 'b:Jn 3, 16', t: 'Jn 3, 16', a: 'Ján', min: 2 }), { miesto: 'pridane2', po: 'pridane1', odkaz: 'c:2026-12-20:0', t: 'Iz 1, 1', min: 2 });
		const pred = riadky(kniha, cela, u), znova = otvor(kniha, cela, pred);
		const co = (l: typeof pred) => l.map(({ miesto, nazov, druh, id, t, a, modlitba, odkaz, text, min }) => ({ miesto, nazov, druh, id, t, a: a ?? '', modlitba, odkaz, text, min }));
		expect(co(riadky(kniha, cela, znova))).toEqual(co(pred));
		expect([...znova.rucne].filter(([, v]) => !v.id).map(([m]) => m)).toEqual(['evanjelium', 'prosby', 'tajomstvo']);
		const inde = bezCitani(znova, '2026-12-27');
		expect([...inde.rucne.keys()]).not.toContain('evanjelium');
		expect([...inde.rucne.keys()]).toContain('prosby');
		expect(inde.pridane.map((p) => p.miesto)).toEqual(['pridane1']);
	});
	it('has the readings of another Mass, and says which reading a song goes with', () => {
		const ine = [c(0, 'citanie', 'Iz 9, 1', { sekcia: 'V noci' }), c(1, 'evanjelium', 'Lk 2, 1', { sekcia: 'V noci', temy: ['narodenie'] }), c(2, 'citanie', 'Iz 52, 7', { sekcia: 'Cez deň', temy: ['pokoj'] }), c(3, 'evanjelium', 'Jn 1, 1', { sekcia: 'Cez deň', temy: ['laska'] })];
		expect(sady(ine)).toEqual([{ i: 0, meno: 'V noci' }, { i: 2, meno: 'Cez deň' }]);
		const vianoce = ['Počas dňa', 'Na úsvite'].map((m, i) => c(i, 'citanie', 'Iz 1, 1', { sekcia: `PRIKÁZANÁ SLÁVNOSŤ: Narodenie Pána (slávnosť), ${m}` }));
		expect(sady(vianoce).map((s) => s.meno)).toEqual(['Počas dňa', 'Na úsvite']);
		expect(sady(vianoce.slice(0, 1))[0].meno).toBe('Narodenie Pána (slávnosť), Počas dňa');
		const z: Zadanie = { ...cela, citania: odSady(ine, 2), citaniaZ: den('2026-12-25')! }, l = riadky(kniha, z, BEZ_ZMENY);
		expect(['citanie1', 'evanjelium'].map((m) => miesto(l, m).odkaz)).toEqual(['c:2026-12-25:2', 'c:2026-12-25:3']);
		expect(temyCitani(z, BEZ_ZMENY)).toEqual([['laska', 'evanjelium'], ['pokoj', 'prvé čítanie']]);
		// a Gospel picked from the Bible is about something nobody knows
		expect(temyCitani(z, dajObsah(BEZ_ZMENY, 'evanjelium', { odkaz: 'm:Jn 3, 16' }))).toEqual([['pokoj', 'prvé čítanie']]);
		const podla: Zadanie = { ...z, podla: 'citania' };
		expect(miesto(riadky(kniha, { ...podla, temyCitani: temyCitani(podla, BEZ_ZMENY) }, BEZ_ZMENY), 'vstup').preco.join()).toContain('(evanjelium)');
	});
	it('keeps where the words are from, also when it says nothing', () => {
		const u = dajObsah(dajObsah(BEZ_ZMENY, 'zalm', { odkaz: 'c:2026-12-20:1', t: 'Ž 23', a: '', zdroj: '' }), 'evanjelium', { odkaz: 'm@ekum:Jn 3, 16', t: 'Jn 3, 16', a: 'Ján', zdroj: 'Ján, 3. kapitola' });
		const l = riadky(kniha, cela, u), znova = riadky(kniha, cela, otvor(kniha, cela, l));
		for (const x of [l, znova]) expect([miesto(x, 'zalm').zdroj, miesto(x, 'evanjelium').zdroj, miesto(x, 'citanie1').zdroj]).toEqual(['', 'Ján, 3. kapitola', undefined]);
	});
});

describe('the order and another proposal', () => {
	const poradie = (l: ReturnType<typeof riadky>) => l.map((x) => x.miesto);
	it('moves a line and an added one, and opens again in the same order', () => {
		let u = pridaj(kniha, BEZ_ZMENY, { miesto: 'pridane1', po: 'zalm', modlitba: 'otcenas' }), l = riadky(kniha, omsa, u);
		const pred = poradie(l);
		u = presun(u, l, 'zaver', 0);
		l = riadky(kniha, omsa, u);
		expect(poradie(l)).toEqual(['zaver', ...pred.filter((m) => m !== 'zaver')]);
		u = presun(u, l, 'pridane1', 1);
		l = riadky(kniha, omsa, u);
		expect(poradie(l)).toEqual(['zaver', 'pridane1', ...pred.filter((m) => m !== 'zaver' && m !== 'pridane1')]);
		expect(poradie(riadky(kniha, omsa, otvor(kniha, omsa, l)))).toEqual(poradie(l));
		u = presun(u, l, 'pridane1', 0);
		expect(poradie(riadky(kniha, omsa, u)).slice(0, 2)).toEqual(['pridane1', 'zaver']);
		// past the ends nothing moves
		expect(presun(u, l, 'zaver', -1)).toBe(u);
		expect(presun(u, l, 'nic', 1)).toBe(u);
	});
	it('keeps a place the order does not know, and one left out', () => {
		const l = riadky(kniha, omsa, BEZ_ZMENY), u = { ...presun(BEZ_ZMENY, l, 'zaver', 0), vynechane: new Set(['aleluja']) };
		expect(poradie(riadky(kniha, omsa, u))).not.toContain('aleluja');
		const viac = poradie(riadky(kniha, { ...omsa, texty: true }, u));
		expect(viac[0]).toBe('zaver');
		expect(new Set(viac).size).toBe(viac.length);
		expect(viac.indexOf('prosby')).toBeLessThan(viac.indexOf('obetovanie'));
	});
	it('proposes the saved songs again, not the ones picked now', () => {
		const pred = riadky(kniha, omsa, BEZ_ZMENY), u = daj(kniha, otvor(kniha, omsa, pred), 'zaver', 7), v = nanovo(podrz(u, riadky(kniha, omsa, u)), () => true);
		expect([...v.rucne.keys()]).toEqual(['zaver']);
		const inak = Array.from({ length: 6 }, (_, i) => riadky(kniha, { ...omsa, zamiesaj: i + 1 }, v));
		expect(inak.every((l) => miesto(l, 'zaver').id === 7)).toBe(true);
		expect(new Set(inak.map((l) => l.map((x) => x.id).join())).size).toBeGreaterThan(1);
		// the same shuffle is the same programme
		expect(riadky(kniha, { ...omsa, zamiesaj: 3 }, v)).toEqual(inak[2]);
	});
	it('picks by the mood and by what the musician plays', () => {
		const k: Kniha = { ...kniha, piesne: [...kniha.piesne, piesen(90, { title: 'Tichá', temy: ['pokoj'], zivost: 2 })], moje: { 11: 9 } };
		const v = (z: Partial<Zadanie>) => riadky(k, { ...omsa, ...z }, BEZ_ZMENY).flatMap((x) => (x.preco.length ? [x.preco.join()] : [])).join('|');
		expect(v({ podla: 'nalada', nalada: 'pokojna' })).toContain('nálada pokojná');
		expect(v({ podla: 'hudobnik' })).toContain('hrávaš ju (9×)');
		expect(v({})).not.toMatch(/nálada|hrávaš/);
	});
	it('takes the liturgical songs of one author, livelier or calmer ones', () => {
		const o = (id: number, ord: Piesen['ord'], artist: string, zivost: number) => piesen(id, { ord, artist, zivost, casti: [], chvaly: [] });
		const k: Kniha = { ...kniha, piesne: [o(201, 'svaty', 'M. Milučký', 2), o(202, 'svaty', 'Ján Krška', 5), o(203, 'baranok', 'Ján Krška', 4), o(204, 'baranok', 'Iný', 1), o(205, 'otcenas', 'Marián Milučký', 3)] };
		expect(autoriOrd(k.piesne)).toEqual([{ k: 'krska', meno: 'Ján Krška', casti: expect.arrayContaining(['svaty', 'baranok']) }, { k: 'milucky', meno: 'Marián Milučký', casti: expect.arrayContaining(['svaty', 'otcenas']) }]);
		const id = (z: Partial<Zadanie>, m: string) => miesto(riadky(k, { ...cela, ...z }, BEZ_ZMENY), m).id, cela: Zadanie = { ...omsa, texty: true };
		expect(['svaty', 'baranok', 'otcenas'].map((m) => id({ ordinar: 'a:krska' }, m))).toEqual([202, 203, undefined]);
		expect(['svaty', 'otcenas'].map((m) => id({ ordinar: 'a:milucky' }, m))).toEqual([201, 205]);
		// and it stays sung when something else changes
		const z: Zadanie = { ...cela, ordinar: 'a:milucky' }, l = riadky(k, z, BEZ_ZMENY);
		expect(miesto(riadky(k, z, podrz(presun(BEZ_ZMENY, l, 'zaver', 0), l)), 'otcenas').id).toBe(205);
		expect([id({ ordinar: 'zive' }, 'svaty'), id({ ordinar: 'pokojne' }, 'svaty')]).toEqual([202, 201]);
	});
});

describe('the hour', () => {
	const dni = ['2027-01-02', '2027-01-03', '2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07'].map((d) => den(d)!);
	it('on Saturday evening and on the eve of a holy day has the texts of the next one', () => {
		const t = (d: string, cas: string) => { const x = textyNa(dni, d, cas)!; return [x.den.d, x.predvecer]; };
		expect(t('2027-01-02', '15:59')).toEqual(['2027-01-02', false]);
		expect(t('2027-01-02', '18:00')).toEqual(['2027-01-03', true]);
		expect(t('2027-01-05', '18:00')).toEqual(['2027-01-06', true]);
		expect(t('2027-01-04', '18:00')).toEqual(['2027-01-04', false]);
		expect(t('2027-01-03', '18:00')).toEqual(['2027-01-03', false]);
		expect(t('2027-01-02', '')).toEqual(['2027-01-02', false]);
		// Christmas Day on a Saturday is Christmas till the night, a feast before a Sunday of Advent is not
		const t2 = (d: string, z: string) => textyNa([den(d)!, den(z)!], d, '18:00')!.den.d;
		expect(t2('2027-12-25', '2027-12-26')).toBe('2027-12-25');
		expect(t2('2029-12-08', '2029-12-09')).toBe('2029-12-09');
		expect(['18', '18:30', '8.30', '830', '1830', '', '25', '18:3', 'večer'].map(citajCas)).toEqual(['18:00', '18:30', '08:30', '08:30', '18:30', '', null, null, null]);
		expect(kedyJe('2027-01-02', '08:30')).toBe('sobota 2. 1. 2027 o 8:30');
		expect(denSlavenia({ den: '2027-01-03', predvecer: true })).toBe('2027-01-02');
	});
});

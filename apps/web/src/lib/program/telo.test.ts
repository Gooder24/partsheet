import { describe, expect, it } from 'vitest';
import { den } from '#lib/server/kalendar.ts';
import { MODLITBY } from './modlitby.ts';
import { PROSBY } from './prosby.ts';
import { DESIATKY, desiatokDna, krokyModlitby, VSETKY_MODLITBY } from './ruzenec.ts';
import { kroky, teloTextu, zalom } from './telo.ts';

describe('a text on the screen', () => {
	it('knows what the people say and starts a slide at an empty line', () => {
		const s = kroky('Prosby', teloTextu('K.: Úvod.\n\nK.: Za Cirkev.\nR.: Prosíme ťa.\n\n\nBez roly'));
		expect(s.map((x) => [x.lines, x.lud, x.part, x.of])).toEqual([[['Úvod.'], undefined, 1, 3], [['Za Cirkev.', 'Prosíme ťa.'], [1], 2, 3], [['Bez roly'], undefined, 3, 3]]);
	});
	it('never leaves an answer without what it answers, nor a slide longer than it can be read', () => {
		for (const [id, m] of Object.entries(MODLITBY)) if (m.omsa) for (const x of krokyModlitby(id)) expect([id, x.lines.length <= 7, x.lines.every((l) => [...l].length <= 42)]).toEqual([id, true, true]);
		for (const p of PROSBY) for (const x of kroky('Prosby', teloTextu(p.text))) {
			expect(x.lines.length).toBeLessThanOrEqual(8);
			expect(x.lud?.[0]).not.toBe(0);
		}
	});
	it('cuts a long story between sentences, every word once', () => {
		const text = Array.from({ length: 40 }, (_, i) => `Toto je ${i}. veta skúšobného príbehu o ceste.`).join(' ').replace(/(\d)\. /g, '$1 ');
		const s = kroky('Čítanie', { odseky: [{ proza: true, r: [{ t: text }] }] });
		expect(s.map((x) => x.lines.join(' ')).join(' ')).toBe(text);
		for (const x of s) { expect(x.lines.length).toBeLessThanOrEqual(6); expect(x.lines.at(-1)).toMatch(/\.$/); }
	});
	it('does not end a line with a one-letter word', () => expect(zalom('Prišiel k nemu a povedal mu o tom, čo sa v meste stalo v noci', 20).some((l) => /(^| )\p{L}$/u.test(l))).toBe(false));
});

describe('the rosary', () => {
	it('is prayed bead by bead with the mystery in every Hail Mary', () => {
		const s = krokyModlitby('r_bolestny_3'), zrnka = s.filter((x) => x.pocet);
		expect(zrnka.map((x) => x.pocet![0])).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
		expect(zrnka[0].lud!.map((i) => zrnka[0].lines[i]).join(' ')).toBe('ktorý bol pre nás tŕním korunovaný.');
		expect(s.at(-1)!.label).toBe('Ó, Ježišu');
	});
	it('has the mysteries of the day', () => {
		const r = (d: string) => desiatokDna(den(d)!).split('_')[1];
		expect(['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08', '2027-01-09', '2027-01-10'].map(r)).toEqual(['radostny', 'bolestny', 'slavnostny', 'svetla', 'bolestny', 'radostny', 'slavnostny']);
	});
	it('every prayer has a number of its own', () => {
		const l = Object.values(VSETKY_MODLITBY).map((m) => m.cislo);
		expect(new Set(l).size).toBe(l.length);
		expect(Object.keys(DESIATKY)).toHaveLength(20);
	});
});

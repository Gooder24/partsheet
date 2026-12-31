import { describe, expect, it } from 'vitest';
import { doplnAkordy, hraSa, lenSlova, riadkySlajdu, vedlaSeba } from './akordy.ts';
import { draftSlides, parseSlides, stepsOf } from './slides.ts';

const sheet = ['Intro: C G Am F', '', '1. C          G', 'Prvá sloha ide takto', 'Am         F', 'a má aj druhý riadok', '', '®: C       G', 'Toto je refrén piesne, ktorý je na jeden riadok plátna pridlhý',
	'Am      F', 'spievame ho všetci', '', '2. Druhá sloha ide inak', 'spievame ho všetci', '®:', '', 'Medzihra: C G'];
const steps = stepsOf(parseSlides(draftSlides(sheet.join('\n'))));
const at = (label: string) => [...riadkySlajdu(sheet, steps.find((s) => s.label === label)!)].sort((a, b) => a - b);

describe('the lines a slide shows', () => {
	it('are marked with their chords, in their own stanza only', () => {
		expect(at('1')).toEqual([2, 3, 4, 5]);
		expect(at('R')).toEqual([7, 8, 9, 10]);
		expect(at('2')).toEqual([12, 13]);
	});
	it('are the played line for a part without words', () => {
		expect(at('Intro')).toEqual([0]);
		expect(at('Medzihra')).toEqual([16]);
	});
	it('are none for words the sheet does not have, and before the song starts', () => {
		expect(riadkySlajdu(sheet, { label: '1', note: '', lines: ['celkom iné slová'], part: 1, of: 1 }).size).toBe(0);
		expect(riadkySlajdu(sheet, null).size).toBe(0);
	});
});

describe('a stanza written without chords', () => {
	const piesen = ['1. D        A', 'Prvá sloha má akordy', 'G      D', 'v oboch riadkoch', '', '®:', 'G        A', 'Refrén ich má tiež', '', '2. Druhá sloha akordy nemá', 'ale hrá sa rovnako', '®:', '', '3. Tretia má', 'o jeden riadok', 'viac ako prvá'];
	const kroky = stepsOf(parseSlides(['[1]', 'Prvá sloha má akordy', 'v oboch riadkoch', '', '[R]', 'Refrén ich má tiež', '', '[2]', 'Druhá sloha akordy nemá', 'ale hrá sa rovnako', '', '[3]', 'Tretia má', 'o jeden riadok', 'viac ako prvá', '', 'Poradie: 1 R 2 R 3'].join('\n')));
	const d = doplnAkordy(piesen, kroky), krok = (label: string) => kroky.find((s) => s.label === label)!;
	const riadky = (label: string) => [...hraSa(d.lines, kroky, krok(label))].sort((a, b) => a - b).map((i) => d.lines[i]);
	it('gets the chords of the first one over the same words of the tune', () => {
		expect(kroky.map((s) => s.label)).toEqual(['1', 'R', '2', 'R', '3']);
		expect(riadky('2').map((l) => l.trim().replace(/\s+/g, ' '))).toEqual(['D A', '2. Druhá sloha akordy nemá', 'G D', 'ale hrá sa rovnako']);
		expect(d.lines[9].indexOf('D')).toBe(3);
		expect([...d.doplnene].map((i) => d.lines[i].trim().replace(/\s+/g, ' '))).toEqual(['D A', 'G D']);
		// nothing that was written is changed
		expect(d.lines.filter((_, i) => !d.doplnene.has(i))).toEqual(piesen);
	});
	it('that has another number of lines lights up the first one', () => {
		expect(riadky('3')).toEqual(piesen.slice(0, 4));
		expect([...riadkySlajdu(d.lines, krok('3'))].map((i) => d.lines[i])).toEqual(piesen.slice(13));
		expect(riadky('R')).toEqual(['G        A', 'Refrén ich má tiež']);
	});
	it('under a row of chords that stands alone is played by that row', () => {
		const sheet = ['C G Am F', '', 'Oblečiem si chválu', 'zahalím sa do nej', '', 'Darujem ti slávu'];
		const st = stepsOf(parseSlides('[1]\nOblečiem si chválu\nzahalím sa do nej\n\n[2]\nDarujem ti slávu'));
		expect([...hraSa(sheet, st, st[0])]).toEqual([0, 2, 3]);
		expect([...hraSa(sheet, st, st[1])]).toEqual([0, 5]);
	});
	it('is words alone for whoever sings, with the part being sung', () => {
		const slova = lenSlova(piesen);
		expect(slova).toEqual(['1. Prvá sloha má akordy', 'v oboch riadkoch', '', '®:', 'Refrén ich má tiež', '', '2. Druhá sloha akordy nemá', 'ale hrá sa rovnako', '®:', '', '3. Tretia má', 'o jeden riadok', 'viac ako prvá']);
		expect([...riadkySlajdu(slova, krok('2'))].map((i) => slova[i])).toEqual(['2. Druhá sloha akordy nemá', 'ale hrá sa rovnako']);
	});
});

describe('the parts side by side', () => {
	const piesen = Array.from({ length: 6 }, (_, c) => [`${c + 1}. C        G`, 'riadok slohy, ktorý má tridsať', 'Am        F', 'a druhý riadok tej istej slohy', '']).flat();
	it('are the whole song at once, in letters as large as they can be', () => {
		const r = vedlaSeba(piesen, 1326, 560, 0.6, 15, 30)!;
		expect(r.cele).toBe(true);
		expect(r.stlpce.length).toBeGreaterThan(1);
		expect(r.stlpce.flat().filter((i) => i >= 0)).toEqual(piesen.flatMap((l, i) => (l ? [i] : [])));
		// no part is cut in two
		for (const st of r.stlpce) expect(st.filter((i) => i >= 0).length % 4).toBe(0);
		expect(vedlaSeba(piesen, 1326, 560, 0.6, r.px + 1, r.px + 1)!.cele).toBe(false);
	});
	it('go on to the right when the song is too long, and are not used where two do not fit', () => {
		expect(vedlaSeba(Array(5).fill(piesen).flat(), 1326, 560, 0.6, 15, 30)).toMatchObject({ px: 15, cele: false });
		expect(vedlaSeba(Array(5).fill(piesen).flat(), 500, 560, 0.6, 15, 30)).toBeNull();
	});
});

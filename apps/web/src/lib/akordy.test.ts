import { describe, expect, it } from 'vitest';
import { riadkySlajdu, vedlaSeba } from './akordy.ts';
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

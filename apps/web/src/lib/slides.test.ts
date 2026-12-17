import { describe, expect, it } from 'vitest';
import { breakLine, draftSlides, parseSlides, stepsOf, textSteps, SCREEN_LINE } from './slides.ts';

const SONG = `Poradie: 1 R 2 R Medzihra B R×2

[1]
Aj keby nekvitol fík,
aj keby nerodila zem,

aj keby nebesá nedoniesli svetlo
v nové ráno.

[R]
Áno, práve vtedy pozdvihnem svoj hlas

[2]
Keď blízky priateľ opustí

[Medzihra] 4 takty

[B]
Lebo verím, v Neho verím!
`;

describe('parseSlides', () => {
	it('reads sections, their slides and the order with repeats', () => {
		const p = parseSlides(SONG);
		expect(p.problems).toEqual([]);
		expect(p.sections.map((s) => [s.label, s.slides.length, s.note])).toEqual([['1', 2, ''], ['R', 1, ''], ['2', 1, ''], ['Medzihra', 0, '4 takty'], ['B', 1, '']]);
		expect(p.order).toEqual(['1', 'R', '2', 'R', 'Medzihra', 'B', 'R', 'R']);
	});

	it('gives every press of Ďalej, a section without words as one press with no lines', () => {
		const steps = stepsOf(parseSlides(SONG));
		expect(steps.map((s) => `${s.label} ${s.part}/${s.of}`)).toEqual(['1 1/2', '1 2/2', 'R 1/1', '2 1/1', 'R 1/1', 'Medzihra 1/1', 'B 1/1', 'R 1/1', 'R 1/1']);
		expect(steps[5]).toEqual({ label: 'Medzihra', note: '4 takty', lines: [], part: 1, of: 1 });
		expect(steps[1].lines).toEqual(['aj keby nebesá nedoniesli svetlo', 'v nové ráno.']);
	});

	it('goes as written without Poradie', () => {
		expect(parseSlides('[R]\nRefrén\n\n[1]\nSloha').order).toEqual(['R', '1']);
	});

	it('says what is wrong instead of dropping it silently', () => {
		const p = parseSlides('Poradie: 1 X\n\n[1]\nSloha\n\n[1]\nIná');
		expect(p.order).toEqual(['1']);
		expect(p.problems).toEqual(['Sekcia [1] je v zápise dvakrát, platí prvá.', 'Poradie spomína X, ale sekcia [X] v zápise nie je.']);
		expect(parseSlides('').problems).toEqual(['V zápise nie je žiadna sekcia.']);
	});

	it('takes words before any label as the first verse and keeps a [: repeat :] as words', () => {
		const p = parseSlides('Prvý riadok\n[: Glória :]');
		expect(p.sections).toEqual([{ label: '1', note: '', slides: [['Prvý riadok', '[: Glória :]']] }]);
	});
});

describe('breakLine', () => {
	it('keeps a short line and cuts a long one where the phrase ends', () => {
		expect(breakLine('Pane, zmiluj sa, zmiluj sa,')).toEqual(['Pane, zmiluj sa, zmiluj sa,']);
		expect(breakLine('Áno, práve vtedy pozdvihnem svoj hlas a budem spievať chvály,').every((l) => [...l].length <= SCREEN_LINE)).toBe(true);
		expect(breakLine('Chválime Ťa, velebíme Ťa, klaniame sa Ti, oslavujeme Ťa,')).toEqual(['Chválime Ťa, velebíme Ťa,', 'klaniame sa Ti, oslavujeme Ťa,']);
	});

	it('never leaves a one-letter word at the end of a line', () => {
		for (const l of breakLine('Namaľovať veľký obraz pred ním všetci v úcte stáť budú navždy')) expect(l).not.toMatch(/\s\S$/);
	});
});

describe('draftSlides', () => {
	const content = [
		'Intro: /: Em C Am G H7 :/',
		'',
		'           Em                   C',
		'1. Aj keby nekvitol fík, aj keby nerodila zem,',
		'A aj keď polia zlyhajú a sýpky prázdne zostanú.',
		'',
		'        G                 D',
		'®: Áno, práve vtedy pozdvihnem svoj hlas,',
		'lebo verím, v Neho verím!',
		'',
		'2. Keď blízky priateľ {Am}opustí a je ťažké odpustiť. ®:',
		'',
		'medzihra',
		'',
		'B: Ježiš je Pán! ®:'
	].join('\n');

	it('turns the songbook source into sections and the order they are sung in', () => {
		const text = draftSlides(content);
		const p = parseSlides(text);
		expect(p.problems).toEqual([]);
		expect(text.split('\n')[0]).toBe('Poradie: Intro 1 R 2 R Medzihra B R');
		expect(p.sections.find((s) => s.label === 'Intro')).toEqual({ label: 'Intro', note: '/: Em C Am G H7 :/', slides: [] });
		// chords, verse numbers and ® marks are gone from the words
		expect(text).not.toMatch(/Em {3}|®|\{Am\}|^1\. /m);
		expect(p.sections.find((s) => s.label === 'B')!.slides).toEqual([['Ježiš je Pán!']]);
	});

	it('breaks long lines and long stanzas for the screen', () => {
		const p = parseSlides(draftSlides('1. ' + Array.from({ length: 6 }, (_, i) => `Riadok číslo ${i + 1} tejto dlhej slohy, ktorý sa na plátno celý nezmestí`).join('\n')));
		const slides = p.sections[0].slides;
		expect(slides.length).toBeGreaterThan(1);
		expect(slides.every((s) => s.length <= 4 && s.every((l) => [...l].length <= SCREEN_LINE))).toBe(true);
	});

	it('numbers verses that have no number and sings ®: alone as the refrain again', () => {
		const text = draftSlides('Prvá sloha\n\n® Refrén náš\n\nDruhá sloha\n\n®:');
		expect(text.split('\n')[0]).toBe('Poradie: 1 R 2 R');
	});

	it('takes a stanza without a number among numbered verses as the refrain, and its first words with dots as the refrain again', () => {
		const text = draftSlides('1. Svet sníval\n\nNa na na na, na na na\n\n2. Svet sníva sny\n\nNa na na na...\n\n2. Ešte raz druhá');
		expect(text).toBe('Poradie: 1 R 2 R 2b\n\n[1]\nSvet sníval\n\n[R]\nNa na na na, na na na\n\n[2]\nSvet sníva sny\n\n[2b]\nEšte raz druhá\n');
	});

	it('keeps a mark that shares its line with the chords of the words below', () => {
		const text = draftSlides('1. C     G\nPrvá sloha\n\n®: Am    F\nRefrén náš\n\nB: C G\nMost\n®:');
		expect(text).toBe('Poradie: 1 R B R\n\n[1]\nPrvá sloha\n\n[R]\nRefrén náš\n\n[B]\nMost\n');
	});
});

describe('textSteps', () => {
	it('starts a slide for each paragraph and never splits a line of the text between slides', () => {
		const steps = textSteps('Modlitba', 'Modlime sa.\nVečný Bože, ty osvecuješ srdcia veriacich svetlom Ducha Svätého;\ndaj, prosíme, aby sme v tomto Duchu poznávali, čo je správne.\n\nAmen.');
		expect(steps.map((s) => s.lines)).toEqual([['Modlime sa.', 'Večný Bože,', 'ty osvecuješ srdcia veriacich', 'svetlom Ducha Svätého;'],
			['daj, prosíme,', 'aby sme v tomto Duchu poznávali,', 'čo je správne.'], ['Amen.']]);
		expect(steps.map((s) => [s.label, s.part, s.of])).toEqual([['Modlitba', 1, 3], ['Modlitba', 2, 3], ['Modlitba', 3, 3]]);
	});
});

import { describe, expect, it } from 'vitest';
import { partAbc } from './transpose';

const tune = (key: string, body: string) => `X:1\nT:t\nL:1/8\nK:${key}\n${body}`;

describe('partAbc', () => {
	it('moves a clarinet part in B a whole tone up and keeps the chords as the guitar plays them', () => {
		expect(partAbc(tune('Dm', '"Dm"D2 F2 A2 ^c2 | "Gm"_B2 G2 |]'), 2)).toBe(tune('Em', '"Dm"E2 G2 B2 ^d2 | "Gm"c2 A2 |]'));
	});

	it('writes the key a transposing instrument reads, with flats or sharps as that key has them', () => {
		expect(partAbc(tune('F', 'F2 A2 c2 B2 |'), 9).split('\n')[3]).toBe('K:D');
		expect(partAbc(tune('Eb', 'E2 |'), 2)).toBe(tune('F', 'F2 |'));
		expect(partAbc(tune('F', 'F2 |'), 7)).toBe(tune('C', 'c2 |'));
	});

	it('keeps an accidental only until the bar line, as ABC reads it', () => {
		expect(partAbc(tune('C', '^F2 F2 | F2'), 2)).toBe(tune('D', '^G2 G2 | G2'));
	});

	it('writes a cello part an octave down in the bass clef', () => {
		expect(partAbc(tune('Dm', 'D2 a2 |'), -12, 'bass')).toBe(tune('Dm clef=bass', 'D,2 A2 |'));
	});

	it('leaves the tune alone for a part in concert pitch', () => {
		const t = tune('Dm', '"Dm"D2 ^C2 |');
		expect(partAbc(t, 0)).toBe(t);
	});
});

describe('partAbc spelling', () => {
	it('keeps the leading tone a sharp an octave down and a tone up', () => {
		expect(partAbc(tune('Dm', 'A2 ^C2 D2 |'), -12, 'bass')).toBe(tune('Dm clef=bass', 'A,2 ^C,2 D,2 |'));
		expect(partAbc(tune('Dm', 'A2 ^C2 D2 |'), 9)).toBe(tune('Bm', 'f2 ^A2 B2 |'));
	});
});

describe('partAbc in concert pitch', () => {
	it('keeps the key as written (Gb is not respelled F# with the notes left behind)', () => {
		const t = tune('Gb', 'G2 A2 B2 c2 |');
		expect(partAbc(t, 0)).toBe(t);
		expect(partAbc(tune('Ebm', 'E2 G2 |'), 0, 'bass')).toBe(tune('Ebm clef=bass', 'E2 G2 |'));
	});
});

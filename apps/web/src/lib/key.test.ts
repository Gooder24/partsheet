import { describe, expect, it } from 'vitest';
import { keyOf, normalSteps, stepsTo } from './key.ts';

describe('keyOf', () => {
	it('reads the key from the first chord', () => {
		expect(keyOf('Ako obrázok\nG   D   Em\nslová')).toBe('G');
		expect(keyOf('Ami  C  G\ntext')).toBe('Am');
		expect(keyOf('Cmaj7 F')).toBe('C');
		expect(keyOf('Ab  Fm')).toBe('Ab');
	});
	it('moves it with the transposition, in Slovak notation', () => {
		expect(keyOf('G D', 2)).toBe('A');
		expect(keyOf('Hm G', 1)).toBe('Cm');
		expect(keyOf('A E', 1)).toBe('B');
		expect(keyOf('G D', -7)).toBe('C');
	});
	it('has no key without chords', () => {
		expect(keyOf('len text\nbez akordov')).toBeNull();
	});
});

describe('stepsTo', () => {
	it('is the transposition from the song\'s key to the given one, the short way round', () => {
		expect(stepsTo('C#m  A  E  H\nNech tvoja sláva', 'Hm')).toBe(-2);
		expect(stepsTo('C  Dm\nZalievaj ma láskou', 'G')).toBe(-5);
		expect(stepsTo('C  Dm', 'C')).toBe(0);
		expect(stepsTo('Am  F', 'F#m')).toBe(-3);
	});
	it('lands on the key keyOf shows, also in Slovak notation (B is B flat)', () => {
		for (const content of ['G D Em', 'Hm G', 'Bb F', 'Es B', 'Am C', 'A  D  E\nslová\nA  Bb  E']) {
			for (let steps = -5; steps <= 6; steps++) {
				const key = keyOf(content, steps)!;
				expect(keyOf(content, stepsTo(content, key)!)).toBe(key);
			}
		}
	});
	it('has none without chords or for a word that is no key', () => {
		expect(stepsTo('len text', 'G')).toBeNull();
		expect(stepsTo('G D', 'tónina')).toBeNull();
		expect(stepsTo('G D', 'Gb')).toBeNull();
	});
});

describe('normalSteps', () => {
	it('keeps every transposition within -5..6', () => {
		expect([7, -7, 12, -6, 6, 0].map(normalSteps)).toEqual([-5, 5, 0, 6, 6, 0]);
	});
});

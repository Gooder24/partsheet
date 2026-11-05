import { describe, expect, it } from 'vitest';
import { keyOf } from './key.ts';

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

import { describe, expect, it } from 'vitest';
import { transposeChordToken } from '@partsheet/engine';
import { keyOf, stepsTo } from '#lib/key.ts';
import { nadviaz, posun, skok } from './ton.ts';

const DUR = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'B', 'H'];

describe('the key a programme moves a song to', () => {
	it('has the name the engine gives it, so the song page opens the song in it', () => {
		for (const k of DUR) for (const s of [-2, -1, 1, 2]) {
			expect([k, s, posun(k, s)]).toEqual([k, s, transposeChordToken(k, s, false)]);
			const text = `${k}    ${posun(k, 5)}    ${posun(k, 7)}    ${k}\nprvý riadok piesne tu`;
			if (keyOf(text) !== k) continue; // the sample chords alone do not say which notation it is
			expect([k, s, stepsTo(text, posun(k, s))]).toEqual([k, s, s]);
			expect(posun(`${k}m`, s)).toBe(`${posun(k, s)}m`);
		}
	});
	it('counts the jump between two songs', () => {
		expect([skok('G', 'G'), skok('G', 'Em'), skok('G', 'D'), skok('G', 'A'), skok('G', 'G#'), skok('G', 'H'), skok('G', 'C#')]).toEqual([0, 0, 1, 1, 2, 3, 4]);
		expect(skok(null, 'G')).toBe(0);
	});
	it('moves only when that removes a jump', () => {
		expect(nadviaz('G', 'D')).toBe('D');
		expect(nadviaz('G', 'H')).toBe('C');
		expect(nadviaz('G', 'C#')).toBe('C');
		expect(nadviaz(null, 'H')).toBe('H');
	});
});

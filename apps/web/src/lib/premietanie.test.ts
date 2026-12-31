import { describe, expect, it } from 'vitest';
import { BYTE_BLANK_OFF, BYTE_BLANK_ON, MAX_BYTE_PLACES, decodeByte, decodePos, encodeMove, encodePos, kde, kopia, placeCount } from './premietanie.ts';

describe('a song keeps its place when the order changes', () => {
	const A = 1, B = 2, C = 3, X = 9;
	const po = (stare: number[], song: number, nove: number[]) => kde(nove, kopia(stare, song), song);
	it('is found by what it is, not by its number', () => {
		expect(po([A, B, C], 1, [X, A, B, C])).toBe(2);
		expect(po([A, B, C], 2, [C, A, B])).toBe(0);
	});
	it('sung twice, the second time stays the second time', () => {
		expect(po([A, B, A, C], 2, [X, A, B, A, C])).toBe(3);
		expect(po([A, B, A, C], 0, [X, A, B, A, C])).toBe(1);
	});
	it('with another number of them it is the nearest one, and none when it is gone', () => {
		expect(po([A, B, A, C], 2, [X, B, A, C])).toBe(2);
		expect(po([A, B], 0, [B, A, C, A])).toBe(1);
		expect(po([A, B], 0, [B, C])).toBe(-1);
		expect(po([], -1, [A])).toBe(-1);
	});
});

describe('1-byte move encoding', () => {
	it('round-trips every valid place including step -1, step === steps.length, and 0-step songs', () => {
		const counts = [3, 0, 2]; // 5 + 2 + 4 = 11 places
		expect(placeCount(counts)).toBe(11);
		const seen = new Set<number>();
		for (let song = 0; song < counts.length; song++) {
			for (let step = -1; step <= counts[song]!; step++) {
				const b = encodeMove(counts, { pos: { song, step }, blank: false });
				expect(b).not.toBeNull();
				expect(b!).toBeGreaterThanOrEqual(0);
				expect(b!).toBeLessThan(MAX_BYTE_PLACES);
				expect(seen.has(b!)).toBe(false);
				seen.add(b!);
				expect(decodeByte(counts, b!)).toEqual({ pos: { song, step }, blank: false });
			}
		}
		expect(seen.size).toBe(11);
		expect(decodeByte(counts, 11)).toBeNull();
	});

	it('handles empty program and blank toggles without losing the place', () => {
		expect(placeCount([])).toBe(1);
		expect(encodePos([], { song: -1, step: -1 })).toBe(0);
		expect(decodePos([], 0)).toEqual({ song: -1, step: -1 });
		expect(decodePos([], 1)).toBeNull();
		expect(encodePos([], { song: 0, step: 0 })).toBeNull();

		const counts = [4, 2];
		expect(encodeMove(counts, { blank: true })).toBe(BYTE_BLANK_ON);
		expect(encodeMove(counts, { blank: false })).toBe(BYTE_BLANK_OFF);
		expect(decodeByte(counts, BYTE_BLANK_ON)).toEqual({ blank: true });
		expect(decodeByte(counts, BYTE_BLANK_OFF)).toEqual({ blank: false });
		// moving and blanking together (e.g. offline combo) cannot fit in one byte -> JSON fallback
		expect(encodeMove(counts, { pos: { song: 0, step: 1 }, blank: true })).toBeNull();
		expect(encodeMove(counts, { pos: { song: 0, step: 1 } })).toBeNull();
	});

	it('falls back to null past the 254-place limit and rejects invalid inputs', () => {
		// 26 songs of 8 steps each -> 26 * 10 = 260 places (> 254)
		const big = Array.from({ length: 26 }, () => 8);
		expect(placeCount(big)).toBe(260);
		// place 253 (song 25, step 2) still fits; place 254 (song 25, step 3) overflows to JSON
		expect(encodePos(big, { song: 25, step: 2 })).toBe(253);
		expect(decodePos(big, 253)).toEqual({ song: 25, step: 2 });
		expect(encodePos(big, { song: 25, step: 3 })).toBeNull();
		expect(encodeMove(big, { pos: { song: 25, step: 3 }, blank: false })).toBeNull();
		// invalid positions and bytes
		expect(encodePos([2], { song: 0, step: -2 })).toBeNull();
		expect(encodePos([2], { song: 0, step: 3 })).toBeNull();
		expect(encodePos([2], { song: 1, step: 0 })).toBeNull();
		expect(encodePos([2], { song: -1, step: -1 })).toBeNull();
		expect(decodeByte([2], -1)).toBeNull();
		expect(decodeByte([2], 256)).toBeNull();
		expect(decodeByte([2], 1.5)).toBeNull();
	});
});

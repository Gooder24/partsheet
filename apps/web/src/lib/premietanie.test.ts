import { describe, expect, it } from 'vitest';
import { kde, kopia } from './premietanie.ts';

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

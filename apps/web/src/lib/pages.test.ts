import { describe, expect, it } from 'vitest';
import { packPages } from './pages.ts';

describe('packPages', () => {
	it('fills the gaps a book order leaves', () => {
		// in book order 60 | 50+40 | 50 is three pages; packed 60+40 | 50+50 is two
		expect(packPages([60, 50, 40, 50], 100)).toEqual([[0, 2], [1, 3]]);
	});
	it('packs short songs together and keeps the songbook order on a page', () => {
		expect(packPages([30, 80, 30, 20], 100)).toEqual([[1, 3], [0, 2]]);
	});
	it('leaves room for the contents on the first page', () => {
		// the first page then holds only the contents
		expect(packPages([50, 50], 100, 40)).toEqual([[0, 1]]);
		expect(packPages([30, 90], 100, 40)).toEqual([[0], [1]]);
	});
	it('gives a song taller than a page its own pages', () => {
		expect(packPages([150, 30, 40], 100)).toEqual([[1, 2], [0]]);
	});
});

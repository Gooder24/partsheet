import { describe, expect, it } from 'vitest';
import { neighbours } from './songList.ts';

const list = { q: 'les', songs: [{ id: 7, title: 'A' }, { id: 3, title: 'B' }, { id: 9, title: 'C' }] };

describe('neighbours', () => {
	it('walks the list the song was opened from', () => {
		expect(neighbours(list, 3)).toEqual({ index: 1, total: 3, q: 'les', search: '?q=les', prev: { id: 7, title: 'A' }, next: { id: 9, title: 'C' } });
	});
	it('stops at both ends', () => {
		expect(neighbours(list, 7)?.prev).toBeNull();
		expect(neighbours(list, 9)?.next).toBeNull();
	});
	it('has nothing for a song outside the list, so the page falls back to the whole library', () => {
		expect(neighbours(list, 1)).toBeNull();
		expect(neighbours(null, 3)).toBeNull();
	});
});

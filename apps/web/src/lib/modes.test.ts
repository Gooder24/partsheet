import { describe, expect, it } from 'vitest';
import { switchPath } from './modes.ts';

describe('switchPath', () => {
	it('keeps the song when switching between song modes', () => {
		expect(switchPath(new URL('http://x/chords/song/149'), 'lyrics')).toBe('/lyrics/song/149');
	});
	it('keeps the search', () => {
		expect(switchPath(new URL('http://x/chords?q=ľúbi'), 'notes')).toBe('/notes?q=%C4%BE%C3%BAbi');
	});
	it('goes to the root of the manager and back', () => {
		expect(switchPath(new URL('http://x/chords/song/149'), 'manager')).toBe('/manager');
		expect(switchPath(new URL('http://x/manager'), 'chords')).toBe('/chords');
	});
});

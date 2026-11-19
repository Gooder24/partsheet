import { describe, expect, it } from 'vitest';
import { swipeTo } from './swipe.ts';

const at = (x: number, y = 300, t = 0) => ({ x, y, t });

describe('swipeTo', () => {
	it('finger to the left is the next song, to the right the previous one', () => {
		expect(swipeTo(at(300), at(150, 310, 200), 390)).toBe('next');
		expect(swipeTo(at(100), at(260, 290, 200), 390)).toBe('prev');
	});
	it('ignores short, slow and mostly vertical moves', () => {
		expect(swipeTo(at(300), at(250, 300, 200), 390)).toBeNull();
		expect(swipeTo(at(300), at(150, 300, 1500), 390)).toBeNull();
		expect(swipeTo(at(300, 100), at(180, 260, 200), 390)).toBeNull();
	});
	it('leaves the screen edges to the system back gesture', () => {
		expect(swipeTo(at(10), at(200, 300, 200), 390)).toBeNull();
		expect(swipeTo(at(380), at(200, 300, 200), 390)).toBeNull();
	});
	it('scrolls a long chord line first and changes the song only at its end', () => {
		expect(swipeTo(at(300), at(150, 300, 200), 390, (d) => d === 'right')).toBeNull();
		expect(swipeTo(at(300), at(150, 300, 200), 390, (d) => d === 'left')).toBe('next');
		expect(swipeTo(at(100), at(260, 300, 200), 390, (d) => d === 'left')).toBeNull();
	});
});

import { describe, expect, it } from 'vitest';
import { barProblems, barsSummary } from './bars.ts';

const tune = (body: string, head = 'M:4/4\nL:1/8') => `X:1\nT:Skúška\n${head}\nK:G\n${body}\n`;

describe('bars that do not fit the meter', () => {
	it('lets a pickup, the last bar and a bar at a repeat be short', () => {
		expect(barProblems(tune('D2 | "G"G2 A2 B2 c2 | d4- d2 B2 |: c2 e2 d2 B2 | A6 :| G6'))).toEqual([]);
	});
	it('counts dots, halves, triplets, chords and rests', () => {
		expect(barProblems(tune('A3/2B/ c2 d4 | (3ABc d2 e2 f2 | [GBd]4 z4 | A>B c<d e/f/g/a/ b2 | Z2 | x8 | {g}A8'))).toEqual([]);
	});
	it('names each bar that is too long or too short in the middle', () => {
		const p = barProblems(tune('G2 A2 B2 c2 | d2 e2 f2 g2 a2 | B2 c2 d2 | G8 | G8'));
		expect(p.map((b) => [b.bar, b.length, b.meter])).toEqual([[2, '5/4', '4/4'], [3, '3/4', '4/4']]);
		expect(barsSummary(p)).toBe('takt 2 má 5/4 namiesto 4/4, takt 3 má 3/4 namiesto 4/4');
	});
	it('reads the meter and the unit, also a change inside the tune', () => {
		expect(barProblems(tune('A B c d e f | g a b c d e', 'M:6/8\nL:1/8'))).toEqual([]);
		expect(barProblems(tune('A4 B4 | A4 B4 | c8 | [M:3/4] A2 B2 c2 | A2 B2 c2 | d6', 'M:C|\nL:1/8'))).toEqual([]);
		// without L: a 4/4 tune is in eighths
		expect(barProblems(tune('A8 | B8 | c8', 'M:4/4'))).toEqual([]);
	});
	it('checks each voice on its own and leaves a free meter alone', () => {
		expect(barProblems(tune('V:1\nA8 | B8 | c8\nV:2\nA4 | B8 | c8')).map((b) => [b.voice, b.bar])).toEqual([]);
		expect(barProblems(tune('V:1\nA8 | B8 | c8 | d8\nV:2\nA8 | B4 | c8 | d8')).map((b) => [b.voice, b.bar])).toEqual([['2', 2]]);
		expect(barProblems(tune('A2 B | c d e f g a b | c', 'M:none\nL:1/8'))).toEqual([]);
	});
	it('says how many more bars are wrong after the first three', () => {
		const p = barProblems(tune('A8 | B6 | c6 | d6 | e6 | f6 | g8'));
		expect(barsSummary(p)).toBe('takt 2 má 3/4 namiesto 4/4, takt 3 má 3/4 namiesto 4/4, takt 4 má 3/4 namiesto 4/4 a ďalších 2');
	});
});

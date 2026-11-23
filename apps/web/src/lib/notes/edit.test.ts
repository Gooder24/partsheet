import { describe, expect, it } from 'vitest';
import { barUnits, dotLength, durationText, insertAfter, itemsOf, letterNote, lengthOf, lengthText, neighbour, noteAt, removeItem, restNote, scaleLength, setLength, setTempo, shiftNote, stretchNote, tempoOf } from './edit';
import { tempoBand, tempoRange, TEMPOS } from './tempo';

const tune = (body: string, key = 'C') => `X:1\nM:4/4\nL:1/8\nK:${key}\n${body}\n`;
const at = (abc: string, token: string, nth = 0) => {
	let start = -1;
	for (let k = 0; k <= nth; k++) start = abc.indexOf(token, start + 1);
	return { start, end: start + token.length };
};

describe('shiftNote', () => {
	it('moves a note a semitone up with the key leaning to sharps or flats', () => {
		const c = tune('C2 D2 E2 F2 |');
		expect(shiftNote(c, at(c, 'C2'), 1)?.abc).toContain('^C2 D2');
		const f = tune('A2 G2 F2 E2 |', 'F');
		expect(shiftNote(f, at(f, 'A2'), 1)?.abc).toContain('\nB2 G2');
		const d = tune('A2 G2 F2 E2 |', 'Dm');
		expect(shiftNote(d, at(d, 'E2'), -1)?.abc).toContain('_E2 |');
	});

	it('uses the key signature: in F major a step down from C is B flat, written without a mark', () => {
		const f = tune('c2 A2 |', 'F');
		expect(shiftNote(f, at(f, 'c2'), -2)?.abc).toContain('\nB2 A2');
	});

	it('crosses the octave and keeps the length', () => {
		const c = tune('B3 c |');
		expect(shiftNote(c, at(c, 'B3'), 1)?.abc).toContain('\nc3 c |');
		expect(shiftNote(c, at(c, 'B3'), 12)?.abc).toContain("\nb3 c |");
		const low = tune('C,2 |');
		expect(shiftNote(low, at(low, 'C,2'), -1)?.abc).toContain('\nB,,2 |');
	});

	it('keeps later notes in the bar sounding the same when the accidental they carried goes away', () => {
		const c = tune('^F2 F2 G2 F2 | F2');
		const out = shiftNote(c, at(c, '^F2'), 1)!;
		expect(out.abc).toContain('\nG2 ^F2 G2 ^F2 | F2');
		expect(out.range).toEqual(at(out.abc, 'G2'));
	});

	it('finds the note when the range includes its chord name', () => {
		const c = tune('"Dm"D2 E2 |');
		expect(shiftNote(c, { start: c.indexOf('"Dm"'), end: c.indexOf('D2') + 2 }, 2)?.abc).toContain('"Dm"E2 E2 |');
	});
});

describe('stretchNote and restNote', () => {
	it('steps the length along 1, 2, 3, 4, 6, 8 eighths', () => {
		const c = tune('C3 D |');
		expect(stretchNote(c, at(c, 'C3'), 1)?.abc).toContain('\nC4 D |');
		expect(stretchNote(c, at(c, 'D'), -1)?.abc).toContain('C3 D |');
		expect(stretchNote(c, at(c, 'C3'), -1)?.abc).toContain('\nC2 D |');
	});
	it('turns a note into a rest and drops its tie', () => {
		const c = tune('C2- C2 D4 |');
		expect(restNote(c, at(c, 'C2'))?.abc).toContain('\nz2 C2 D4 |');
	});
});

describe('noteAt', () => {
	it('finds the note at a caret in the tune, not in a chord name or a header line', () => {
		const c = tune('"Dm"D2 ^F2 G2 A2 |');
		const f = c.indexOf('^F2');
		expect(noteAt(c, f + 1)).toEqual({ start: f, end: f + 3 });
		expect(noteAt(c, f + 3)).toEqual({ start: f, end: f + 3 });
		// a caret between two notes picks the one after it
		const g = c.indexOf('G2');
		expect(noteAt(c, g - 1)).toEqual({ start: f, end: f + 3 });
		expect(noteAt(c, c.indexOf('A2'))).toEqual({ start: c.indexOf('A2'), end: c.indexOf('A2') + 2 });
		expect(noteAt(c, c.indexOf('Dm') + 1)).toBeNull();
		expect(noteAt(c, c.indexOf('K:C') + 2)).toBeNull();
	});
});

describe('editing without the text (MuseScore keys)', () => {
	it('walks notes and rests with ← →, past chord names and header lines', () => {
		const c = tune('"Am"A2 z2 | B4 |]');
		expect(itemsOf(c).map((i) => i.text)).toEqual(['A2', 'z2', 'B4']);
		expect(neighbour(c, null, 1)).toEqual(at(c, 'A2'));
		expect(neighbour(c, at(c, 'A2'), 1)).toEqual(at(c, 'z2'));
		expect(neighbour(c, at(c, '"Am"A2'), 1)).toEqual(at(c, 'z2'));
		expect(neighbour(c, at(c, 'B4'), 1)).toEqual(at(c, 'B4'));
		expect(neighbour(c, null, -1)).toEqual(at(c, 'B4'));
	});

	it('reads and writes lengths as fractions of L:', () => {
		expect(lengthOf('')).toEqual([1, 1]);
		expect(lengthOf('/')).toEqual([1, 2]);
		expect(lengthOf('//')).toEqual([1, 4]);
		expect(lengthOf('3/2')).toEqual([3, 2]);
		expect(lengthText(4, 2)).toBe('2');
		expect(lengthText(1, 2)).toBe('/');
		expect(lengthText(3, 2)).toBe('3/2');
		expect(barUnits(tune(''))).toBe(8);
		expect(barUnits('M:3/4\nL:1/4\nK:C\n')).toBe(3);
	});

	it('sets a length with 3 to 7, halves and doubles with Q and W, dots with .', () => {
		const c = tune('A2 B |');
		expect(setLength(c, at(c, 'A2'), [1, 2])?.abc).toContain('\nA4 B |');
		expect(setLength(c, at(c, 'A2'), [1, 8])?.abc).toContain('\nA B |');
		expect(durationText(c, [1, 16])).toBe('/');
		expect(scaleLength(c, at(c, 'B'), 0.5)?.abc).toContain('A2 B/ |');
		expect(scaleLength(c, at(c, 'A2'), 2)?.abc).toContain('\nA4 B');
		expect(dotLength(c, at(c, 'A2'))?.abc).toContain('\nA3 B');
		const dotted = dotLength(c, at(c, 'A2'))!;
		expect(dotLength(dotted.abc, dotted.range)?.abc).toContain('\nA2 B');
	});

	it('a letter makes the picked note that letter in the key, nearest to where it was', () => {
		const f = tune('c2 A2 |', 'F');
		expect(letterNote(f, at(f, 'c2'), 'b')?.abc).toContain('\nB2 A2');
		expect(letterNote(f, at(f, 'c2'), 'e')?.abc).toContain('\ne2 A2');
		const r = tune('A2 z2 |');
		expect(letterNote(r, at(r, 'z2'), 'g')?.abc).toContain('\nA2 G2 |');
	});

	it('note input puts a note after the picked one and starts a new bar when the bar is full', () => {
		const c = tune('A4 B4 |]');
		const out = insertAfter(c, at(c, 'B4'), 'c', '2')!;
		expect(out.abc).toContain('\nA4 B4 | c2 |]');
		expect(out.abc.slice(out.range.start, out.range.end)).toBe('c2');
		const blank = 'X:1\nM:4/4\nL:1/8\nK:C\n';
		const first = insertAfter(blank, null, 'g', '2')!;
		expect(first.abc).toBe('X:1\nM:4/4\nL:1/8\nK:C\nG2\n');
		expect(insertAfter(first.abc, first.range, 'z', '2')?.abc).toContain('\nG2 z2\n');
	});

	it('Ctrl Delete takes the note away and picks the next one', () => {
		const c = tune('A2 B2- B2 c2 |');
		const out = removeItem(c, at(c, 'B2-'))!;
		expect(out.abc).toContain('\nA2 B2 c2 |');
		expect(out.range).toEqual(at(out.abc, 'B2'));
	});

	it('keeps the tempo in Q: and says it as a band', () => {
		const c = tune('A2 |');
		expect(tempoOf(c)).toBeNull();
		const q = setTempo(c, 144);
		expect(q).toContain('Q:1/4=144\nK:C');
		expect(tempoOf(q)).toBe(144);
		expect(tempoOf(setTempo(q, 72))).toBe(72);
		expect(setTempo(q, null)).toBe(c);
		expect(tempoBand(144).label).toBe('rýchle');
		expect(tempoBand(70).label).toBe('mierne pomalé');
		expect(TEMPOS.map(tempoRange)).toEqual(['do 69', '70–89', '90–109', '110–129', 'od 130']);
	});
});

describe('review fixes (Gemini 4 Neon, PR #5)', () => {
	it('keys with five or more sharps in minor keep their sharps', () => {
		// G#m has F# C# G# D# A#: ↑ on its A (A#) is B, not A#'s neighbour in c mol
		const c = tune('A2 |', 'G#m');
		expect(shiftNote(c, at(c, 'A2'), 1)?.abc).toContain('\nB2 |');
	});
	it('removing the last note leaves nothing picked', () => {
		const c = tune('C2 |');
		expect(removeItem(c, at(c, 'C2'))?.range).toBeNull();
	});
});

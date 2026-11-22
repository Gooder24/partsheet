import { describe, expect, it } from 'vitest';
import { abcKey, melodyLine, melodyToAbc, slovakChord, type Melody } from './melody';

// a steady 120 bpm: a beat every half second, an eighth every quarter second
const beats = Array.from({ length: 33 }, (_, i) => i * 0.5);
const song = (notes: Melody['notes'], chords: Melody['chords'] = [], key = 'C'): Melody => ({
	notes,
	beats,
	tempo: 120,
	key,
	chords
});

describe('melodyLine', () => {
	it('keeps the louder of two overlapping notes', () => {
		const line = melodyLine(song([[0, 1, 60, 50], [0.2, 1, 64, 90]]));
		expect(line.map((n) => n.midi)).toEqual([64]);
	});

	it('folds a note detected an octave off back next to its neighbours', () => {
		const line = melodyLine(
			song([[0, 0.5, 60, 80], [0.5, 1, 62, 80], [1, 1.5, 76, 80], [1.5, 2, 65, 80], [2, 2.5, 67, 80]])
		);
		expect(line.map((n) => n.midi)).toEqual([60, 62, 64, 65, 67]);
	});

	it('closes a breath up to a quarter between notes but keeps a real rest', () => {
		const line = melodyLine(song([[0, 0.5, 72, 80], [0.75, 1, 74, 80], [2, 2.5, 76, 80]]));
		expect(line).toEqual([
			{ at: 0, len: 3, midi: 72 },
			{ at: 3, len: 1, midi: 74 },
			{ at: 8, len: 2, midi: 76 }
		]);
	});

	it('writes a low man\'s melody an octave up, where the treble staff has it', () => {
		const line = melodyLine(song([[0, 0.5, 50, 80], [0.5, 1, 53, 80], [1, 1.5, 57, 80]]));
		expect(line.map((n) => n.midi)).toEqual([62, 65, 69]);
	});
});

describe('abcKey', () => {
	it('reads a major key as minor when the song opens on its relative minor', () => {
		expect(abcKey(song([], [[0, 2, 'Dm'], [2, 4, 'C'], [4, 6, 'F']], 'F')).name).toBe('Dm');
	});
	it('stays major otherwise', () => {
		expect(abcKey(song([], [[0, 2, 'F'], [2, 4, 'C']], 'F')).name).toBe('F');
	});
});

describe('slovakChord', () => {
	it('writes B as H and B flat as B, like Akordy', () => {
		expect(['B', 'Bb', 'A#m', 'Bm7', 'C#', 'Eb'].map(slovakChord)).toEqual(['H', 'B', 'Bm', 'Hm7', 'C#', 'Eb']);
	});
});

describe('melodyToAbc', () => {
	it('writes bars of 4/4 with chords above and ties across the bar line', () => {
		const abc = melodyToAbc(
			song([[0, 1, 60, 80], [1, 1.5, 64, 80], [1.5, 2.5, 67, 80]], [[0, 2, 'C'], [2, 4, 'G']]),
			'Skúška'
		);
		expect(abc).toBe('X:1\nT:Skúška\nM:4/4\nL:1/8\nQ:1/4=120\nK:C\n"C"C4 E2 G2- | "G"G2 z6 |]\n');
	});

	it('spells B flat in F major from the key signature and marks a raised leading tone', () => {
		const abc = melodyToAbc(song([[0, 0.5, 70, 80], [0.5, 1, 73, 80], [1, 1.5, 74, 80]], [[0, 2, 'Dm']], 'F'), 't');
		expect(abc).toContain('K:Dm');
		expect(abc).toContain('"Dm"B2 ^c2 d2 z2 |]');
	});
});

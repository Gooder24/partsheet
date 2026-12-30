import { describe, expect, it } from 'vitest';
import { barProblems } from './bars.ts';
import { abcKey, melodyToAbc, slovakChord, syllables, type Melody } from './melody.ts';
import { parseTune, struck } from './tune.ts';

/** What the service would hear when someone sings this: [syllables of a word, its pitches, its lengths in beats]. */
function sung(words: [string, number[], number[]][], o: { beat?: number; low?: number; late?: number; chords?: [number, string][]; key?: string; text?: string } = {}): Melody {
	const beat = o.beat ?? 0.6;
	const notes: Melody['notes'] = [];
	const heard: NonNullable<Melody['words']> = [];
	let t = 0;
	const at = (b: number) => 2 + b * beat + (o.late ?? 0);
	for (const [w, pitches, lens] of words) {
		const from = t;
		pitches.forEach((p, i) => { if (p) notes.push([at(t), at(t + lens[i]!) - 0.04, p + (o.low ?? 0) + (i % 2 ? 0.12 : -0.1)]); t += lens[i]!; });
		if (w) heard.push([at(from) + 0.05, at(t) - 0.1, w, 0.9]);
	}
	const total = t;
	const chords = (o.chords ?? [[0, 'C']]).map(([b, name], i, all): [number, number, string] => [2 + b * beat, 2 + (all[i + 1]?.[0] ?? total) * beat, name]);
	return { notes, beats: Array.from({ length: Math.ceil(total) + 8 }, (_, i) => 2 + (i - 3) * beat), tempo: 60 / beat, key: o.key ?? 'C', chords, words: heard, text: o.text };
}
const pitches = (abc: string) => struck(parseTune(abc)).map((n) => n.midi);

describe('melodyToAbc', () => {
	const ANICKA = sung([['Anička,', [72, 72, 72], [1, 1, 2]], ['dušička,', [74, 74, 74], [1, 1, 2]], ['nekašli,', [76, 74, 72], [1, 1, 2]], ['nekašli', [71, 69, 67], [1, 1, 2]],
		['aby', [72, 74], [2, 2]], ['ma', [76], [4]], ['mamička', [74, 74, 74], [1, 1, 2]], ['nenašli', [71, 74, 72], [1, 1, 2]]],
	{ low: -0.35, late: 0.05, chords: [[0, 'C'], [4, 'G'], [8, 'C'], [12, 'G'], [16, 'C'], [24, 'G'], [28, 'C']] });

	it('writes a tuned-down, late sung tune as it is meant: pitches, lengths, bars, words, chords', () => {
		const out = melodyToAbc(ANICKA, 'Anička')!;
		expect(out.meter).toBe('4/4');
		expect(pitches(out.abc)).toEqual([72, 72, 72, 74, 74, 74, 76, 74, 72, 71, 69, 67, 72, 74, 76, 74, 74, 74, 71, 74, 72]);
		expect(barProblems(out.abc)).toEqual([]);
		const t = parseTune(out.abc);
		expect(t.key).toBe('C');
		expect(t.bars[0]!.notes.map((n) => n.len / 840)).toEqual([1, 1, 2]);
		expect(t.bars[0]!.notes.map((n) => n.lyric)).toEqual(['A-', 'nič-', 'ka,']);
		expect(t.bars.slice(0, 3).map((b) => b.chords[0]?.name)).toEqual(['C', 'G', 'C']);
	});
	it('hears a waltz from its chords and takes another meter when asked', () => {
		const m = sung(Array.from({ length: 8 }, (_, i): [string, number[], number[]] => ['lalala', [72, 76, 79 - (i % 3)], [1, 1, 1]]), { chords: [[0, 'C'], [3, 'F'], [6, 'G'], [9, 'C'], [12, 'F'], [15, 'C'], [18, 'G'], [21, 'C']] });
		expect(melodyToAbc(m, 'Valčík')!.meter).toBe('3/4');
		expect(melodyToAbc(m, 'Valčík', '4/4')!.abc).toContain('M:4/4');
	});
	it('takes the first verse and refrain of the corrected text, with its spelling', () => {
		const line: [string, number[], number[]][] = [['spatril', [69, 69], [1, 1]], ['som', [71], [1]], ['kometu', [72, 71, 69], [1, 1, 3]]];
		const m = sung([...line, ...line, ...line, ...line], { text: '1. Spatril [Am]som kométu\nspatril som kometu\n\nR: spatril som kometu\n\n2. spatril som kometu' });
		const notes = struck(parseTune(melodyToAbc(m, 'Kométa')!.abc));
		expect(notes).toHaveLength(18);
		expect(notes.slice(0, 6).map((n) => n.lyric)).toEqual(['Spat-', 'ril', 'som', 'ko-', 'mé-', 'tu']);
	});
	it('writes 6/8 when the syllables fall on thirds of the beat', () => {
		const m = sung(Array.from({ length: 8 }, (_, i): [string, number[], number[]] => ['lalala', [72, 71, i % 2 ? 67 : 69], [1 / 3, 1 / 3, 1 / 3]]), { chords: [[0, 'C'], [2, 'G'], [4, 'C'], [6, 'G']], beat: 0.9 });
		const out = melodyToAbc(m, 'Na tri')!;
		expect(out.meter).toBe('6/8');
		expect(barProblems(out.abc)).toEqual([]);
	});
	it('keeps the tune without words when only a speech after the song was heard', () => {
		const m = { ...ANICKA, words: ANICKA.words!.map(([s, e, w, p]): [number, number, string, number] => [s + 200, e + 200, w, p]) };
		const out = melodyToAbc(m, 'Anička')!;
		expect(pitches(out.abc)).toHaveLength(21);
		expect(out.abc).not.toContain('w:');
	});
	it('gives nothing when nobody sings', () => {
		expect(melodyToAbc({ ...ANICKA, notes: [], words: [] }, 'x')).toBeNull();
	});
});

describe('words and names', () => {
	it('splits Slovak and Czech words where they are sung', () => {
		const cut = (w: string) => syllables(w).join('-');
		expect(['zmizela', 'mamička', 'viem', 'vlk', 'sestra', 'chlapec', 'maličký', 'o', 'dolina', 'srdce'].map(cut)).toEqual(['zmi-ze-la', 'ma-mič-ka', 'viem', 'vlk', 'ses-tra', 'chla-pec', 'ma-lič-ký', 'o', 'do-li-na', 'srd-ce']);
	});
	it('names chords and keys the Slovak way', () => {
		expect([slovakChord('Bm7'), slovakChord('Bb'), slovakChord('F#'), slovakChord('A#', true)]).toEqual(['Hm7', 'B', 'F#', 'B']);
		const m = sung([['', [62, 65, 69, 74, 72, 70, 69, 67, 65, 64, 62], [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2]]], { key: 'F', chords: [[0, 'Dm'], [4, 'Gm'], [6, 'A7'], [8, 'Dm']] });
		expect(abcKey(m)).toBe('Dm');
	});
});

// A part for a transposing instrument: the whole tune moved by semitones, key signature included, every note spelled
// in the new key. Chord names in quotes stay as they are, so the chords above a clarinet part are still the ones the
// guitar plays from Akordy (the approved Noty design, obr-03-noty).
import { ACC, LETTERS, NOTE, PC, accText, fifthsOf, pitchText, signature, spellPitch } from './edit';

const MAJOR_FIFTHS: Record<number, number> = { 0: 0, 7: 1, 2: 2, 9: 3, 4: 4, 11: 5, 6: 6, 5: -1, 10: -2, 3: -3, 8: -4, 1: -5 };
const MAJOR_BY_FIFTHS = ['Gb', 'Db', 'Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F#'];

/** The K: field moved by semitones: "Dm" + 2 → "Em". Everything after the key (clef=, middle=) is kept. */
function moveKey(field: string, by: number): { field: string; fifths: number } {
	const m = /^(\s*)([A-G][#b]?)(m(?!aj|ix)|min)?(.*)$/.exec(field);
	if (!m) return { field, fifths: fifthsOf(field) };
	const minor = !!m[3];
	const fifths = fifthsOf(field);
	const majorPc = (((fifths * 7) % 12) + 12) % 12;
	const newMajor = (majorPc + by + 120) % 12;
	const newFifths = MAJOR_FIFTHS[newMajor];
	const majorName = MAJOR_BY_FIFTHS[newFifths + 6];
	const tonicPc = minor ? (newMajor + 9) % 12 : newMajor;
	const sig = signature(newFifths);
	const t = spellPitch(60 + tonicPc, sig);
	const name = minor ? t.letter + (t.acc === 1 ? '#' : t.acc === -1 ? 'b' : '') + m[3] : majorName;
	return { field: m[1] + name + m[4], fifths: newFifths };
}

/** Letter steps a transposition moves by: from the old tonic's letter to the new one's, in the octave `by` points to. */
function letterSteps(oldKey: string, newKey: string, by: number): number {
	const a = LETTERS.indexOf(oldKey.trim()[0]);
	const b = LETTERS.indexOf(newKey.trim()[0]);
	if (a < 0 || b < 0) return Math.round((by * 7) / 12);
	const base = (((b - a) % 7) + 7) % 7;
	// the octave whose letter distance is nearest to the semitones
	return [base - 14, base - 7, base, base + 7, base + 14].reduce((best, d) => (Math.abs((d * 12) / 7 - by) < Math.abs((best * 12) / 7 - by) ? d : best));
}

/** The tune for a part: moved by `by` semitones, in the bass clef when the part reads it. Notes move by key degree,
 * so the leading tone stays a sharp (C# in d mol is D# in e mol). */
export function partAbc(abc: string, by: number, clef: 'treble' | 'bass' = 'treble'): string {
	let sig: Record<string, number> = {};
	let newSig: Record<string, number> = {};
	let steps = Math.round((by * 7) / 12);
	return abc
		.split('\n')
		.map((line) => {
			const head = /^([A-Za-z]):(.*)$/.exec(line);
			if (head?.[1] === 'K') {
				const field = head[2].replace(/\s*clef=\S+/, '');
				sig = signature(fifthsOf(field));
				// a part in concert pitch keeps the key as written (Gb stays Gb, not F#)
				const moved = by ? moveKey(field, by) : { field, fifths: fifthsOf(field) };
				newSig = signature(moved.fifths);
				steps = by ? letterSteps(field, moved.field, by) : 0;
				return 'K:' + moved.field + (clef === 'bass' ? ' clef=bass' : '');
			}
			if (head || line.startsWith('%') || !by) return line;
			// chord names, annotations and decorations are not notes
			const masked = line.replace(/"[^"]*"|![^!]*!|\[[A-Za-z]:[^\]]*\]/g, (x) => ' '.repeat(x.length));
			let out = '';
			let last = 0;
			let carried: Record<string, number> = {};
			let written: Record<string, number> = {};
			let barFrom = 0;
			for (const n of masked.matchAll(NOTE)) {
				if (masked.slice(barFrom, n.index).includes('|')) {
					carried = {};
					written = {};
				}
				barFrom = n.index;
				const [text, acc, letter, marks, len] = n;
				const upper = letter.toUpperCase();
				const octave = (letter === upper ? 4 : 5) + (marks.match(/'/g)?.length ?? 0) - (marks.match(/,/g)?.length ?? 0);
				if (acc !== undefined) carried[upper + octave] = ACC[acc];
				const midi = (octave + 1) * 12 + PC[upper] + (carried[upper + octave] ?? sig[upper] ?? 0) + by;
				const degree = octave * 7 + LETTERS.indexOf(upper) + steps;
				let p = { letter: LETTERS[((degree % 7) + 7) % 7], octave: Math.floor(degree / 7), acc: 0 };
				p.acc = midi - ((p.octave + 1) * 12 + PC[p.letter]);
				// a double sharp or flat is spelled as its plain neighbour instead
				if (Math.abs(p.acc) > 1) p = spellPitch(midi, newSig);
				const mark = p.acc === (written[p.letter + p.octave] ?? newSig[p.letter] ?? 0) ? '' : accText(p.acc);
				if (mark) written[p.letter + p.octave] = p.acc;
				out += line.slice(last, n.index) + mark + pitchText(p.letter, p.octave) + len;
				last = n.index + text.length;
			}
			return out + line.slice(last);
		})
		.join('\n');
}

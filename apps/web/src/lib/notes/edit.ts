// Changing one note of an ABC tune from the notes editor: the note clicked in the staff (abcjs gives its
// startChar and endChar) moves by a semitone or an octave, gets longer or shorter, or becomes a rest. The text stays
// the source; these only rewrite the one token, so whatever else is typed around it is kept as written.

export type Range = { start: number; end: number };
export type Edited = { abc: string; range: Range };

export const PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
export const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const ORDER = ['F', 'C', 'G', 'D', 'A', 'E', 'B'];
const KEY_FIFTHS: Record<string, number> = {
	C: 0, G: 1, D: 2, A: 3, E: 4, B: 5, 'F#': 6, 'C#': 7, F: -1, Bb: -2, Eb: -3, Ab: -4, Db: -5, Gb: -6, Cb: -7
};
// a note: accidental, letter, octave marks, then its length
export const NOTE = /(\^\^|\^|__|_|=)?([A-Ga-g])([,']*)(\d*(?:\/+\d*)?)/g;
export const ACC: Record<string, number> = { '^^': 2, '^': 1, '': 0, '=': 0, _: -1, __: -2 };

type Token = { at: number; text: string; acc: string | undefined; letter: string; marks: string; len: string };

/** Sharps or flats of a K: field ("Dm", "Bb", "F#m clef=bass"), from -7 to 7. */
export function fifthsOf(key: string): number {
	const k = /^\s*([A-G][#b]?)(m(?!aj|ix)|min)?/.exec(key);
	if (!k) return 0;
	return (KEY_FIFTHS[k[1]] ?? 0) - (k[2] ? 3 : 0);
}

/** A key signature as the accidental of each letter. */
export function signature(fifths: number): Record<string, number> {
	const sig: Record<string, number> = {};
	if (fifths > 0) ORDER.slice(0, fifths).forEach((l) => (sig[l] = 1));
	if (fifths < 0) [...ORDER].reverse().slice(0, -fifths).forEach((l) => (sig[l] = -1));
	return sig;
}

/** The key signature of the tune's last K: line before a position. */
function signatureAt(abc: string, pos: number): Record<string, number> {
	const k = [...abc.slice(0, pos).matchAll(/^K:(.*)$/gm)].at(-1);
	return k ? signature(fifthsOf(k[1])) : {};
}

/** Notes of the bar around a position, without chord names, text in quotes, decorations and header lines. */
function barNotes(abc: string, pos: number): { from: number; to: number; notes: Token[] } {
	const lineStart = abc.lastIndexOf('\n', pos - 1) + 1;
	const barStart = Math.max(lineStart, abc.lastIndexOf('|', pos - 1) + 1);
	let to = abc.slice(pos).search(/[|\n]/);
	to = to < 0 ? abc.length : pos + to;
	const notes: Token[] = [];
	const text = abc.slice(barStart, to).replace(/"[^"]*"|![^!]*!|\[[A-Za-z]:[^\]]*\]/g, (m) => ' '.repeat(m.length));
	for (const m of text.matchAll(NOTE)) {
		notes.push({ at: barStart + m.index, text: m[0], acc: m[1], letter: m[2], marks: m[3], len: m[4] });
	}
	return { from: barStart, to, notes };
}

/** The note at a caret in the text (in it or right after it), for editing from the keyboard; null on a header line. */
export function noteAt(abc: string, pos: number): Range | null {
	const lineStart = abc.lastIndexOf('\n', pos - 1) + 1;
	if (/^[A-Za-z]:/.test(abc.slice(lineStart, lineStart + 2))) return null;
	const notes = barNotes(abc, pos).notes;
	const t = notes.find((n) => n.at <= pos && pos < n.at + n.text.length) ?? notes.find((n) => pos === n.at + n.text.length);
	return t ? { start: t.at, end: t.at + t.text.length } : null;
}

const octaveOf = (t: Token) => (t.letter === t.letter.toLowerCase() ? 5 : 4) + (t.marks.match(/'/g)?.length ?? 0) - (t.marks.match(/,/g)?.length ?? 0);
const spot = (t: Token) => t.letter.toUpperCase() + octaveOf(t);

/** Each note's sounding accidental in its bar: written, carried from earlier in the bar, or from the key. */
function sounding(notes: Token[], sig: Record<string, number>): number[] {
	const carried: Record<string, number> = {};
	return notes.map((t) => {
		if (t.acc !== undefined) carried[spot(t)] = ACC[t.acc];
		return carried[spot(t)] ?? sig[t.letter.toUpperCase()] ?? 0;
	});
}

export const accText = (acc: number) => ({ 2: '^^', 1: '^', 0: '=', [-1]: '_', [-2]: '__' })[acc] ?? '';

export function pitchText(letter: string, octave: number): string {
	return octave >= 5 ? letter.toLowerCase() + "'".repeat(octave - 5) : letter + ','.repeat(4 - octave);
}

/** A MIDI pitch in a key: the letter the key already has for it, else a natural, else a sharp or flat as the key leans. */
export function spellPitch(midi: number, sig: Record<string, number>): { letter: string; acc: number; octave: number } {
	const pc = ((midi % 12) + 12) % 12;
	const flats = Object.values(sig).some((v) => v < 0);
	const letter =
		LETTERS.find((l) => (PC[l] + (sig[l] ?? 0) + 12) % 12 === pc) ??
		LETTERS.find((l) => PC[l] === pc) ??
		LETTERS.find((l) => (PC[l] + (flats ? -1 : 1) + 12) % 12 === pc)!;
	const acc = ((pc - PC[letter] + 18) % 12) - 6;
	return { letter, acc, octave: Math.floor((midi - PC[letter] - acc) / 12) - 1 };
}

/** The note token the range points at (abcjs's range of a note can include its chord name in quotes). */
function noteIn(abc: string, range: Range) {
	const bar = barNotes(abc, range.start);
	const i = bar.notes.findIndex((t) => t.at >= range.start && t.at < Math.max(range.end, range.start + 1));
	return i < 0 ? null : { ...bar, i };
}

/** Moves the note by semitones, spelled with the key's sharps or flats, and keeps the rest of the bar sounding the same. */
export function shiftNote(abc: string, range: Range, semitones: number): Edited | null {
	const found = noteIn(abc, range);
	if (!found) return null;
	const { notes, i } = found;
	const sig = signatureAt(abc, range.start);
	const before = sounding(notes, sig);
	const t = notes[i];
	const midi = (octaveOf(t) + 1) * 12 + PC[t.letter.toUpperCase()] + before[i] + semitones;
	const { letter, acc, octave } = spellPitch(midi, sig);
	const carried: Record<string, number> = {};
	notes.slice(0, i).forEach((n, k) => (carried[spot(n)] = before[k]));
	const mark = acc === (carried[letter + octave] ?? sig[letter] ?? 0) ? '' : accText(acc);
	const text = mark + pitchText(letter, octave) + t.len;
	const m = [...text.matchAll(NOTE)][0];
	const replaced: Token = { at: t.at, text, acc: m[1], letter: m[2], marks: m[3], len: m[4] };

	// later notes in the bar must keep sounding as before: write out an accidental they used to carry
	const after = sounding(notes.map((n, k) => (k === i ? replaced : n)), sig);
	const edits: { at: number; del: number; ins: string }[] = [{ at: t.at, del: t.text.length, ins: text }];
	notes.forEach((n, k) => {
		if (k <= i || n.acc !== undefined || after[k] === before[k]) return;
		edits.push({ at: n.at, del: 0, ins: accText(before[k]) });
	});
	let out = abc;
	for (const e of edits.sort((a, b) => b.at - a.at)) out = out.slice(0, e.at) + e.ins + out.slice(e.at + e.del);
	return { abc: out, range: { start: t.at, end: t.at + text.length } };
}

const LENGTHS = ['1', '2', '3', '4', '6', '8'];
/** One step longer or shorter on the eighth-note grid: 1, 2, 3, 4, 6, 8 eighths. */
export function stretchNote(abc: string, range: Range, by: 1 | -1): Edited | null {
	const found = noteIn(abc, range);
	if (!found) return null;
	const t = found.notes[found.i];
	const now = LENGTHS.indexOf(t.len === '' ? '1' : t.len);
	if (now < 0) return null;
	const next = LENGTHS[Math.min(LENGTHS.length - 1, Math.max(0, now + by))];
	const text = t.text.slice(0, t.text.length - t.len.length) + (next === '1' ? '' : next);
	return { abc: abc.slice(0, t.at) + text + abc.slice(t.at + t.text.length), range: { start: t.at, end: t.at + text.length } };
}

/** The note becomes a rest of the same length. */
export function restNote(abc: string, range: Range): Edited | null {
	const found = noteIn(abc, range);
	if (!found) return null;
	const t = found.notes[found.i];
	const text = 'z' + t.len;
	// a tie into the rest means nothing any more
	const end = abc[t.at + t.text.length] === '-' ? t.at + t.text.length + 1 : t.at + t.text.length;
	return { abc: abc.slice(0, t.at) + text + abc.slice(end), range: { start: t.at, end: t.at + text.length } };
}

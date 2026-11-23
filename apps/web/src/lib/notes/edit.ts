// Changing one note of an ABC tune from the notes editor: the note clicked in the staff (abcjs gives its
// startChar and endChar) moves by a semitone or an octave, gets longer or shorter, or becomes a rest. The text stays
// the source; these only rewrite the one token, so whatever else is typed around it is kept as written.

export type Range = { start: number; end: number };
export type Edited = { abc: string; range: Range };

export const PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
export const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const ORDER = ['F', 'C', 'G', 'D', 'A', 'E', 'B'];
const KEY_FIFTHS: Record<string, number> = {
	C: 0, G: 1, D: 2, A: 3, E: 4, B: 5, 'F#': 6, 'C#': 7, 'G#': 8, 'D#': 9, 'A#': 10, F: -1, Bb: -2, Eb: -3, Ab: -4, Db: -5, Gb: -6, Cb: -7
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

// --- the editor without the text: MuseScore's keys on the notes and rests of the tune

type Item = { at: number; text: string; rest: boolean; letter: string; len: string };
// a note or a rest (z, x) with its length; chord names, decorations, inline fields and comments are masked first
const ITEM = /(\^\^|\^|__|_|=)?([A-Ga-gzx])([,']*)(\d*(?:\/+\d*)?)/g;

/** Every note and rest of the tune's body in order, header and lyrics lines left out. */
export function itemsOf(abc: string): Item[] {
	const items: Item[] = [];
	const k = /^K:.*$/m.exec(abc);
	let pos = k ? k.index + k[0].length + 1 : 0;
	for (const line of abc.slice(pos).split('\n')) {
		if (!/^[A-Za-z]:/.test(line)) {
			const text = line.replace(/"[^"]*"|![^!]*!|\[[A-Za-z]:[^\]]*\]|%.*$/g, (m) => ' '.repeat(m.length));
			for (const m of text.matchAll(ITEM)) {
				items.push({ at: pos + m.index, text: m[0], rest: m[2] === 'z' || m[2] === 'x', letter: m[2], len: m[4] });
			}
		}
		pos += line.length + 1;
	}
	return items;
}

const rangeOf = (i: Item): Range => ({ start: i.at, end: i.at + i.text.length });
// the item a range points at (abcjs's range can start at the chord name in quotes before it)
const itemIn = (items: Item[], r: Range) => items.findIndex((t) => t.at >= r.start && t.at < Math.max(r.end, r.start + 1));

/** The note or rest before or after the picked one (← →); with none picked, the first or the last. */
export function neighbour(abc: string, range: Range | null, by: 1 | -1): Range | null {
	const items = itemsOf(abc);
	if (!items.length) return null;
	const i = range ? itemIn(items, range) : -1;
	if (i < 0) return rangeOf(by > 0 ? items[0] : items[items.length - 1]);
	return rangeOf(items[Math.min(items.length - 1, Math.max(0, i + by))]);
}

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
/** An ABC length ("", "2", "3/2", "/2", "/", "//") as a fraction of the L: unit. */
export function lengthOf(len: string): [number, number] {
	const m = /^(\d*)(\/*)(\d*)$/.exec(len);
	if (!m) return [1, 1];
	const n = m[1] ? Number(m[1]) : 1;
	const d = m[3] ? Number(m[3]) : 2 ** m[2].length;
	return [n, m[2] ? d : 1];
}
export function lengthText(n: number, d: number): string {
	const g = gcd(n, d);
	[n, d] = [n / g, d / g];
	if (d === 1) return n === 1 ? '' : String(n);
	return n === 1 ? (d === 2 ? '/' : `/${d}`) : `${n}/${d}`;
}
const fraction = (field: string | undefined, fallback: [number, number]): [number, number] => {
	const m = /^\s*(\d+)\/(\d+)/.exec(field ?? '');
	return m ? [Number(m[1]), Number(m[2])] : fallback;
};
const header = (abc: string, f: string) => new RegExp(`^${f}:(.*)$`, 'm').exec(abc)?.[1];
/** The L: unit, 1/8 when the tune does not say. */
const unitOf = (abc: string) => fraction(header(abc, 'L'), [1, 8]);
/** One bar in L: units: M:4/4 with L:1/8 is 8; C is 4/4 and C| 2/2. */
export function barUnits(abc: string): number {
	const m = header(abc, 'M')?.trim();
	const [n, d] = m === 'C' ? [4, 4] : m === 'C|' ? [2, 2] : fraction(m, [4, 4]);
	const [un, ud] = unitOf(abc);
	return (n * ud) / (d * un);
}

function withLength(abc: string, range: Range, make: (n: number, d: number) => [number, number] | null): Edited | null {
	const items = itemsOf(abc);
	const t = items[itemIn(items, range)];
	if (!t) return null;
	const next = make(...lengthOf(t.len));
	if (!next) return null;
	const text = t.text.slice(0, t.text.length - t.len.length) + lengthText(...next);
	return { abc: abc.slice(0, t.at) + text + abc.slice(t.at + t.text.length), range: { start: t.at, end: t.at + text.length } };
}

/** MuseScore's duration keys: 1 sixty-fourth, 2 thirty-second, 3 sixteenth, 4 eighth, 5 quarter, 6 half, 7 whole. */
export const DURATIONS = { '1': [1, 64], '2': [1, 32], '3': [1, 16], '4': [1, 8], '5': [1, 4], '6': [1, 2], '7': [1, 1] } as const satisfies Record<string, [number, number]>;
/** A written length for a note value (1/4 a quarter) in the tune's L: unit. */
export function durationText(abc: string, [vn, vd]: readonly [number, number]): string {
	const [un, ud] = unitOf(abc);
	return lengthText(vn * ud, vd * un);
}
export const setLength = (abc: string, range: Range, value: readonly [number, number]): Edited | null => {
	const [un, ud] = unitOf(abc);
	return withLength(abc, range, () => [value[0] * ud, value[1] * un]);
};
/** Q halves and W doubles the length, from a sixty-fourth to a whole bar and a half. */
export const scaleLength = (abc: string, range: Range, by: 2 | 0.5): Edited | null => {
	const [un, ud] = unitOf(abc);
	return withLength(abc, range, (n, d) => {
		const [nn, nd] = by === 2 ? [n * 2, d] : [n, d * 2];
		const whole = (nn * un) / (nd * ud);
		return whole < 1 / 64 || whole > 1.5 ? null : [nn, nd];
	});
};
/** "." puts a dot on the length or takes it away (3/2 of it). */
export const dotLength = (abc: string, range: Range): Edited | null =>
	withLength(abc, range, (n, d) => (n % 3 === 0 ? [(n / 3) * 2, d] : [n * 3, d * 2]));

/** The sounding pitch of a note item (its accidental, one carried in the bar, or the key's). */
function midiOf(abc: string, t: Item): number | null {
	if (t.rest) return null;
	const bar = barNotes(abc, t.at);
	const k = bar.notes.findIndex((n) => n.at === t.at);
	if (k < 0) return null;
	const n = bar.notes[k];
	return (octaveOf(n) + 1) * 12 + PC[n.letter.toUpperCase()] + sounding(bar.notes, signatureAt(abc, t.at))[k];
}
/** The pitch the last note before a position sounds, or the c above middle C. */
function pitchBefore(abc: string, items: Item[], pos: number): number {
	for (let k = items.length - 1; k >= 0; k--) {
		if (items[k].at >= pos) continue;
		const m = midiOf(abc, items[k]);
		if (m !== null) return m;
	}
	return 72;
}

/** A letter key: the picked note or rest becomes that letter in the key, the octave nearest to where the tune was. */
export function letterNote(abc: string, range: Range, letter: string): Edited | null {
	const items = itemsOf(abc);
	const t = items[itemIn(items, range)];
	const L = letter.toUpperCase();
	if (!t || !(L in PC)) return null;
	const near = midiOf(abc, t) ?? pitchBefore(abc, items, t.at);
	const pc = (PC[L] + (signatureAt(abc, t.at)[L] ?? 0) + 12) % 12;
	const target = near + ((((pc - near) % 12) + 18) % 12) - 6;
	// a rest is first written as the letter, then moved to the pitch: shiftNote spells it and keeps the bar right
	let out = abc;
	let at = rangeOf(t);
	if (t.rest) {
		const plain = pitchText(L, Math.floor(target / 12) - 1) + t.len;
		out = abc.slice(0, t.at) + plain + abc.slice(t.at + t.text.length);
		at = { start: t.at, end: t.at + plain.length };
	}
	const now = midiOf(out, itemsOf(out).find((i) => i.at === at.start)!)!;
	if (now === target) return { abc: out, range: at };
	return shiftNote(out, at, target - now);
}

/** R and the letters in note input: a new note or rest after the picked one (at the end with none), after a bar line
 * when its bar is full. */
export function insertAfter(abc: string, range: Range | null, what: string, len: string): Edited | null {
	const items = itemsOf(abc);
	const i = range ? itemIn(items, range) : -1;
	let pos: number;
	if (i >= 0) {
		const t = items[i];
		pos = t.at + t.text.length + (abc[t.at + t.text.length] === '-' ? 1 : 0);
	} else {
		const body = abc.trimEnd();
		pos = body.endsWith('|]') ? body.length - 2 : body.length;
		while (pos > 0 && abc[pos - 1] === ' ') pos--;
	}
	// how much of the bar is filled up to here
	const lineStart = abc.lastIndexOf('\n', pos - 1) + 1;
	const barStart = Math.max(lineStart, abc.lastIndexOf('|', pos - 1) + 1);
	const filled = items.filter((t) => t.at >= barStart && t.at < pos)
		.reduce((sum, t) => { const [n, d] = lengthOf(t.len); return sum + n / d; }, 0);
	const startsLine = /^[A-Za-z]:/.test(abc.slice(lineStart, pos)) || pos === lineStart;
	const bar = filled >= barUnits(abc) - 1e-9 && !/\|\s*$/.test(abc.slice(barStart - 1, pos)) ? ' |' : '';
	const lead = startsLine && !bar ? (abc[pos - 1] === '\n' || pos === 0 ? '' : '\n') : `${bar} `;
	const token = (what === 'z' ? 'z' : pitchText(what.toUpperCase(), 5)) + len;
	const out = abc.slice(0, pos) + lead + token + abc.slice(pos);
	const at = { start: pos + lead.length, end: pos + lead.length + token.length };
	if (what === 'z') return { abc: out, range: at };
	// written as a rest of the same length first, so letterNote picks the octave nearest to the note before
	const asRest = out.slice(0, at.start) + 'z' + len + out.slice(at.end);
	return letterNote(asRest, { start: at.start, end: at.start + 1 + len.length }, what);
}

/** Ctrl Delete: the note or rest goes away with its tie; the one after it (or before) is picked. */
/** Ctrl Delete leaves nothing picked when the last note went. */
export function removeItem(abc: string, range: Range): { abc: string; range: Range | null } | null {
	const items = itemsOf(abc);
	const i = itemIn(items, range);
	if (i < 0) return null;
	const t = items[i];
	let end = t.at + t.text.length + (abc[t.at + t.text.length] === '-' ? 1 : 0);
	if (abc[end] === ' ') end++;
	const out = abc.slice(0, t.at) + abc.slice(end);
	const left = itemsOf(out);
	const next = left.find((x) => x.at >= t.at) ?? left.at(-1);
	return { abc: out, range: next ? rangeOf(next) : null };
}

/** The tempo in beats a minute from Q: ("1/4=144" or "144"), null without one. */
export function tempoOf(abc: string): number | null {
	const q = /^Q:\s*(?:\d+\/\d+\s*=\s*)?(\d+)/m.exec(abc);
	return q ? Number(q[1]) : null;
}
/** Writes the tempo as Q:1/4=bpm above K:, or takes it away. */
export function setTempo(abc: string, bpm: number | null): string {
	const without = abc.replace(/^Q:.*\n?/m, '');
	if (!bpm) return without;
	const k = /^K:/m.exec(without);
	const at = k ? k.index : 0;
	return without.slice(0, at) + `Q:1/4=${Math.round(bpm)}\n` + without.slice(at);
}

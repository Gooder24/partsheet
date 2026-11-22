// A recording's sung melody → ABC, the notation Noty keeps and edits (lib/notes/abc.ts draws it).
// The melody comes from spevnik-audio on asus (melody.py: Basic Pitch on the vocals that demucs split off):
// raw note events in seconds, the beats it tracked, its key and its chords. Here they become one line on an
// eighth-note grid in 4/4, spelled in the key, with the chords above it in Slovak notation (H, B = B flat).

export type Melody = {
	/** [start s, end s, MIDI pitch, velocity 0–127] */
	notes: [number, number, number, number][];
	/** beat times in seconds, one per quarter note */
	beats: number[];
	tempo: number;
	/** major key root from the chord analysis, e.g. "F" */
	key: string;
	/** [start s, end s, chord name in English notation, "N" for none] */
	chords: [number, number, string][];
};

type Note = { at: number; len: number; midi: number };

const PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
// fifths of each major key root, the key signature
const FIFTHS: Record<number, number> = { 0: 0, 7: 1, 2: 2, 9: 3, 4: 4, 11: 5, 6: 6, 5: -1, 10: -2, 3: -3, 8: -4, 1: -5 };
const SHARPS_ORDER = ['F', 'C', 'G', 'D', 'A', 'E', 'B'];

const rootPc = (name: string) => {
	const m = /^([A-H])([#b]?)/.exec(name);
	if (!m) return null;
	const base = m[1] === 'H' ? 11 : PC[m[1]];
	return (base + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + 12) % 12;
};
const isMinor = (name: string) => /^[A-H][#b]?m(?!aj)/.test(name);

/** Seconds → position in eighths, following the tracked beats (a sung song drifts from a fixed tempo). */
function eighthsAt(beats: number[], t: number): number {
	if (beats.length < 2) return Math.round(t / 0.25);
	let i = beats.findIndex((b) => b > t) - 1;
	if (i < 0) i = t < beats[0] ? 0 : beats.length - 2;
	const span = beats[i + 1] - beats[i];
	return Math.round((i + (t - beats[i]) / span) * 2);
}

/** One voice: on overlap the louder note wins; a note an octave away from its neighbours is a detection slip. */
export function melodyLine(m: Melody): Note[] {
	const sorted = [...m.notes].sort((a, b) => a[0] - b[0]);
	const mono: [number, number, number, number][] = [];
	for (const n of sorted) {
		const last = mono.at(-1);
		if (last && n[0] < last[1] - 0.05) {
			if (n[3] > last[3]) mono[mono.length - 1] = [...n];
			continue;
		}
		mono.push([...n]);
	}
	const pitches = mono.map((n) => n[2]);
	mono.forEach((n, i) => {
		const near = pitches.slice(Math.max(0, i - 4), i).concat(pitches.slice(i + 1, i + 5)).sort((a, b) => a - b);
		if (!near.length) return;
		const median = near[Math.floor(near.length / 2)];
		while (n[2] - median > 8) n[2] -= 12;
		while (median - n[2] > 8) n[2] += 12;
	});
	// the tune stays within about an octave of its middle, and is written where the treble staff has it
	// (a man sings it an octave lower, as songbooks print it)
	const all = mono.map((n) => n[2]).sort((a, b) => a - b);
	const middle = all[Math.floor(all.length / 2)] ?? 67;
	const lift = middle < 60 ? 12 : middle > 79 ? -12 : 0;
	for (const n of mono) {
		while (n[2] < middle - 10) n[2] += 12;
		while (n[2] > middle + 12) n[2] -= 12;
		n[2] += lift;
	}
	const notes: Note[] = [];
	for (const [s, e, midi] of mono) {
		const at = Math.max(0, eighthsAt(m.beats, s));
		const end = Math.max(at + 1, eighthsAt(m.beats, e));
		const last = notes.at(-1);
		if (last && at < last.at + last.len) {
			if (at <= last.at) continue;
			last.len = at - last.at;
		}
		notes.push({ at, len: end - at, midi });
	}
	// legato: a gap up to a quarter after a note is the singer breathing between syllables, not a rest
	notes.forEach((n, i) => {
		const next = notes[i + 1];
		if (next && next.at - (n.at + n.len) <= 2) n.len = next.at - n.at;
	});
	return notes;
}

/** The ABC key: minor when the song starts or ends on the relative minor chord. */
export function abcKey(m: Melody): { name: string; fifths: number; tonic: number } {
	const major = rootPc(m.key) ?? 0;
	const named = m.chords.filter((c) => c[2] !== 'N' && c[2] !== 'X').map((c) => c[2]);
	const relMinor = (major + 9) % 12;
	const ends = [named[0], named.at(-1)].filter((c): c is string => !!c);
	const minor = ends.some((c) => isMinor(c) && rootPc(c) === relMinor);
	const fifths = FIFTHS[major];
	const tonic = minor ? relMinor : major;
	const name = spellPc(tonic, fifths, tonic) + (minor ? 'm' : '');
	return { name, fifths, tonic };
}

/** A pitch class as letter + accidental: flats in flat keys, sharps in sharp keys, the leading tone always raised. */
function spell(pc: number, fifths: number, tonic: number): { letter: string; acc: number } {
	const natural = LETTERS.find((l) => PC[l] === pc);
	if (natural) return { letter: natural, acc: 0 };
	const signature = keySignature(fifths);
	const sharp = LETTERS.find((l) => (PC[l] + 1) % 12 === pc)!;
	const flat = LETTERS.find((l) => (PC[l] + 11) % 12 === pc)!;
	if (signature[flat] === -1) return { letter: flat, acc: -1 };
	if (pc === (tonic + 11) % 12) return { letter: sharp, acc: 1 };
	if (signature[sharp] === 1) return { letter: sharp, acc: 1 };
	if (signature[flat] === -1) return { letter: flat, acc: -1 };
	return fifths < 0 ? { letter: flat, acc: -1 } : { letter: sharp, acc: 1 };
}
const spellPc = (pc: number, fifths: number, tonic: number) => {
	const s = spell(pc, fifths, tonic);
	return s.letter + (s.acc === 1 ? '#' : s.acc === -1 ? 'b' : '');
};

function keySignature(fifths: number): Record<string, number> {
	const sig: Record<string, number> = {};
	if (fifths > 0) SHARPS_ORDER.slice(0, fifths).forEach((l) => (sig[l] = 1));
	if (fifths < 0) [...SHARPS_ORDER].reverse().slice(0, -fifths).forEach((l) => (sig[l] = -1));
	return sig;
}

/** ABC pitch letters: C is middle C (MIDI 60), c the octave above, C, the octave below. */
function abcPitch(letter: string, octave: number): string {
	if (octave >= 5) return letter.toLowerCase() + "'".repeat(octave - 5);
	return letter + ','.repeat(4 - octave);
}

const LENGTHS = [8, 6, 4, 3, 2, 1];
function pieces(len: number): number[] {
	const out: number[] = [];
	while (len > 0) {
		const l = LENGTHS.find((x) => x <= len)!;
		out.push(l);
		len -= l;
	}
	return out;
}
const lenText = (l: number) => (l === 1 ? '' : String(l));

/** English chord name from the analysis → Slovak notation as Akordy writes it (B → H, Bb or A# → B). */
export function slovakChord(name: string): string {
	return name.replace(/^([A-G])([#b]?)/, (_, l: string, a: string) => {
		const pc = (PC[l] + (a === '#' ? 1 : a === 'b' ? -1 : 0) + 12) % 12;
		if (pc === 11) return 'H';
		if (pc === 10) return 'B';
		return l + a;
	});
}

/** The melody as an ABC tune: 4/4, eighth-note grid, four bars a line, chords in quotes above their note. */
export function melodyToAbc(m: Melody, title: string): string {
	const key = abcKey(m);
	const signature = keySignature(key.fifths);
	const notes = melodyLine(m);
	const chordAt = new Map<number, string>();
	let lastChord = '';
	for (const [s, , name] of m.chords) {
		if (name === 'N' || name === 'X' || name === lastChord) continue;
		lastChord = name;
		chordAt.set(Math.max(0, eighthsAt(m.beats, s)), slovakChord(name));
	}
	const end = Math.max(...notes.map((n) => n.at + n.len), ...[...chordAt.keys()].map((k) => k + 1), 1);
	const total = Math.ceil(end / 8) * 8;
	// what sounds at each eighth: a note index or -1 for rest
	const owner = new Array<number>(total).fill(-1);
	notes.forEach((n, i) => owner.fill(i, n.at, n.at + n.len));

	let body = '';
	let barAcc: Record<string, number> = {};
	let t = 0;
	while (t < total) {
		const i = owner[t];
		// a run ends at a different owner, at a new note, at a bar line or at a chord change
		let u = t + 1;
		while (u < total && owner[u] === i && u % 8 !== 0 && !chordAt.has(u) && !(i >= 0 && notes[i].at === u)) u++;
		const chord = chordAt.get(t);
		const continues = i >= 0 && u < total && owner[u] === i;
		let token = '';
		if (i < 0) token = pieces(u - t).map((l) => 'z' + lenText(l)).join('');
		else {
			const midi = notes[i].midi;
			const { letter, acc } = spell(midi % 12, key.fifths, key.tonic);
			const octave = Math.floor((midi - acc) / 12) - 1;
			const id = letter + octave;
			const current = barAcc[id] ?? signature[letter] ?? 0;
			const mark = acc === current ? '' : acc === 1 ? '^' : acc === -1 ? '_' : '=';
			barAcc[id] = acc;
			const p = abcPitch(letter, octave);
			const ls = pieces(u - t);
			token = ls.map((l, k) => (k === 0 ? mark : '') + p + lenText(l) + (k < ls.length - 1 || continues ? '-' : '')).join('');
		}
		if (t % 2 === 0 && t % 8 !== 0) body += ' ';
		body += (chord ? `"${chord}"` : '') + token;
		t = u;
		if (t % 8 === 0) {
			barAcc = {};
			body += t === total ? ' |]' : t % 32 === 0 ? ' |\n' : ' | ';
		}
	}
	return [`X:1`, `T:${title}`, `M:4/4`, `L:1/8`, `Q:1/4=${Math.round(m.tempo)}`, `K:${key.name}`, body.trim()].join('\n') + '\n';
}

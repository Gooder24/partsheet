// The tune for the heligónka, as the table Slovak players read (rows II, I, basses, bellows, words: Martin Čerňanský's,
// pesnicky.orava.sk), and for the diatonic mouth organ, as hole numbers. Both play other notes in and out, so the tune
// first moves to a key the instrument has. The button numbers hold for every heligónka tuning; only the pitch differs.
import { chordOf, moveChord, withChords, type Chord } from './harmony.ts';
import { struck, type Struck, type Tune } from './tune.ts';

export type Dir = 'tlak' | 'tah';
/** Two rows C and F, numbered from the chin; button 1 are the semitones. [push, pull] */
const ROW_I: Record<number, [number, number]> = { 1: [66, 68], 2: [52, 55], 3: [55, 59], 4: [60, 62], 5: [64, 65], 6: [67, 69], 7: [72, 71], 8: [76, 74], 9: [79, 77], 10: [84, 81], 11: [88, 83] };
const ROW_II: Record<number, [number, number]> = { 1: [75, 73], 2: [57, 60], 3: [60, 64], 4: [65, 67], 5: [69, 70], 6: [72, 74], 7: [77, 76], 8: [81, 79], 9: [84, 82], 10: [89, 86] };

export type Button = { row: 1 | 2; n: number; dir: Dir; midi: number };
export const BUTTONS: Button[] = ([[1, ROW_I], [2, ROW_II]] as const).flatMap(([row, all]) =>
	Object.entries(all).flatMap(([n, [push, pull]]) => [
		{ row, n: Number(n), dir: 'tlak' as const, midi: push },
		{ row, n: Number(n), dir: 'tah' as const, midi: pull }
	]));

/** The bass buttons, as [bass, chord], by the way the bellows go. C7 and G7 sound on the pull. */
const BASSES: { root: number; minor: boolean; dir: Dir; bass: string; chord: string }[] = [
	{ root: 0, minor: false, dir: 'tlak', bass: 'C', chord: 'c' },
	{ root: 0, minor: false, dir: 'tah', bass: 'C', chord: 'c' },
	{ root: 5, minor: false, dir: 'tlak', bass: 'F', chord: 'f' },
	{ root: 7, minor: false, dir: 'tah', bass: 'G', chord: 'g' },
	{ root: 10, minor: false, dir: 'tlak', bass: 'B', chord: 'b' },
	{ root: 10, minor: false, dir: 'tah', bass: 'B', chord: 'b' },
	{ root: 9, minor: false, dir: 'tlak', bass: 'A', chord: 'a' },
	{ root: 2, minor: true, dir: 'tah', bass: 'D', chord: 'd' }
];

export type Col = {
	at: number; len: number; dir: Dir | null;
	/** the buttons pressed here, the melody first; `until` in ticks of the bar when they are held past this column */
	press: Button[];
	until: number;
	held?: boolean;
	bass?: string;
	lyric?: string;
};
export type HeliBar = { slots: Col[]; len: number; from: number; beat: number; full: number; repeatStart?: boolean; repeatEnd?: boolean; end?: boolean; ending?: string };
export type Heli = { bars: HeliBar[]; key: string; shift: number; made: boolean; /** chords the instrument does not have, and what plays instead */ swapped: boolean };

const mod = (n: number) => ((n % 12) + 12) % 12;
const share = (a: Chord, root: number, minor: boolean) => { const tones = [root, root + (minor ? 3 : 4), root + 7].map(mod); return a.tones.filter((t) => tones.includes(t)).length; };

/** The bass for a chord with the bellows going one way: the chord itself, else one with two notes in common, else none. */
function bassFor(c: Chord | null, dir: Dir): { bass: string; chord: string; cost: number; swapped: boolean } | null {
	if (!c) return null;
	let best: { bass: string; chord: string; cost: number; swapped: boolean } | null = null;
	for (const b of BASSES) {
		if (b.dir !== dir) continue;
		const own = b.root === c.root && b.minor === c.minor;
		const near = share(c, b.root, b.minor);
		if (!own && near < 2) continue;
		const cost = own ? (b.root === 0 && dir === 'tah' ? 0.15 : 0) : b.root === c.root ? 0.9 : 1.3;
		if (!best || cost < best.cost) best = { bass: b.bass, chord: b.chord, cost, swapped: !own };
	}
	return best;
}

type Move = { press: Button[]; dir: Dir; cost: number };

function movesFor(n: Struck, by: number, chord: Chord | null, second: boolean): Move[] {
	const out: Move[] = [];
	for (const b of BUTTONS) {
		if (b.midi !== n.midi + by) continue;
		const bass = bassFor(chord, b.dir);
		const base = (chord ? (bass ? bass.cost : 2.2) : 0) + (b.n === 1 ? 0.8 : 0) + (b.n > 9 ? 0.4 : 0);
		out.push({ press: [b], dir: b.dir, cost: base + (second ? 1.2 : 0) });
		if (!second) continue;
		for (const c of BUTTONS) {
			const down = b.midi - c.midi;
			// a third or a sixth below, on the same pull, within reach of the hand
			if (c.dir !== b.dir || c.n === 1 || ![3, 4, 8, 9].includes(down) || Math.abs(b.n - c.n) > 4) continue;
			const fits = chord ? (chord.tones.includes(mod(c.midi)) ? 0 : 0.5) : 0;
			out.push({ press: [b, c], dir: b.dir, cost: base + fits + (b.row === c.row ? 0 : 0.35) });
		}
	}
	return out;
}

const KEY_NAMES: Record<string, string> = { C: 'C dur', F: 'F dur', Dm: 'd mol', Am: 'a mol', Gm: 'g mol', G: 'G dur', Bb: 'B dur' };

/** The tune in the heligónka's table, or null when it has notes the instrument cannot play in any key. */
export function heligonka(source: Tune, second = true): Heli | null {
	const { tune, made } = withChords(source);
	const notes = struck(tune);
	if (!notes.length) return null;
	const starts: number[] = [];
	tune.bars.reduce((t, b) => (starts.push(t), t + b.len), 0);
	const changes = tune.bars.flatMap((b, i) => b.chords.map((c) => ({ at: starts[i]! + c.at, name: c.name })));
	const minor = /^[A-G][#b]?(m(?!aj|ix)|min)/.test(tune.key);
	const letter = /^([A-G])([#b]?)/.exec(tune.key)!;
	const tonic = mod({ C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[letter[1]!]! + (letter[2] === '#' ? 1 : letter[2] === 'b' ? -1 : 0));

	let best: { cost: number; path: Move[]; by: number; key: string; segs: { at: number; chord: Chord }[] } | null = null;
	const homes: [string, number, number][] = minor ? [['Dm', 2, 0], ['Am', 9, 0.6], ['Gm', 7, 0.7]] : [['F', 5, 0], ['C', 0, 0], ['Bb', 10, 0.8], ['G', 7, 0.8]];
	for (const [key, home, price] of homes) for (const octave of [-24, -12, 0, 12]) {
		const by = mod(home - tonic) + octave;
		const segs = changes.map((x) => ({ at: x.at, chord: chordOf(moveChord(x.name, mod(by)))! }));
		const chordAt = (t: number) => segs.findLast((s) => s.at <= t)?.chord ?? null;
		const moves = notes.map((n) => movesFor(n, by, chordAt(n.at), second));
		if (moves.some((m) => !m.length)) continue;
		let costs = moves[0]!.map((m) => m.cost);
		const back: number[][] = [];
		for (let i = 1; i < notes.length; i++) {
			const gap = notes[i]!.at - notes[i - 1]!.at;
			const from: number[] = [];
			costs = moves[i]!.map((m, j) => {
				let least = Infinity;
				let at = 0;
				moves[i - 1]!.forEach((p, k) => {
					// turning the bellows on quick notes is work; so is jumping rows and far buttons
					const a = p.press[0]!;
					const b = m.press[0]!;
					const v = costs[k]! + (p.dir === m.dir ? 0 : gap < 420 ? 1.1 : 0.45) + (a.row === b.row ? 0 : 0.3)
						+ Math.max(0, Math.abs(a.n - b.n) - 2) * 0.3 + (p.press.length === m.press.length ? 0 : 0.4);
					if (v < least) { least = v; at = k; }
				});
				from[j] = at;
				return least + m.cost;
			});
			back.push(from);
		}
		const middle = notes.reduce((a, n) => a + n.midi + by, 0) / notes.length;
		const cost = Math.min(...costs) / notes.length + price + Math.max(0, Math.abs(middle - 74) - 5) * 0.08;
		if (best && best.cost <= cost) continue;
		let at = costs.indexOf(Math.min(...costs));
		const path = [moves.at(-1)![at]!];
		for (let i = back.length - 1; i >= 0; i--) path.unshift(moves[i]![(at = back[i]![at]!)]!);
		best = { cost, path, by, key, segs };
	}
	if (!best) return null;

	let swapped = false;
	const bars = tune.bars.map((b, i): HeliBar => {
		const from = starts[i]!;
		const to = from + b.len;
		// um-ca: in 2/4 two halves of a beat, in 3/4 bass and two chords, in 4/4 four beats
		const full = b.full || b.len;
		const beats = Math.round(full / b.beat);
		const step = beats <= 2 ? b.beat / b.split : b.beat;
		const pulses: { at: number; bass: boolean }[] = [];
		for (let t = 0, k = 0; t < full; t += step, k++) pulses.push({ at: from + t - b.from, bass: beats === 3 || (beats <= 2 && b.split === 3) ? k % 3 === 0 : k % 2 === 0 });
		const inBar = pulses.filter((p) => p.at >= from && p.at < to);
		const times = [...new Set([from, ...notes.map((n) => n.at), ...inBar.map((p) => p.at)])].filter((t) => t >= from && t < to).sort((x, y) => x - y);
		const slots = times.map((t, k): Col => {
			const j = notes.findLastIndex((n) => n.at <= t);
			const n = j >= 0 && t < notes[j]!.at + notes[j]!.len ? notes[j]! : null;
			// in a rest the bellows go the way the next note needs
			const m = best.path[n ? j : Math.min(j + 1, notes.length - 1)]!;
			const struckNow = n?.at === t;
			const over = n && !struckNow && t === from;
			const pulse = inBar.find((p) => p.at === t);
			const chord = best.segs.findLast((s) => s.at <= t)?.chord ?? null;
			const bass = pulse && chord ? bassFor(chord, m.dir) : null;
			if (bass?.swapped) swapped = true;
			const len = (times[k + 1] ?? to) - t;
			return {
				at: t - from, len, dir: n || bass ? m.dir : null, press: struckNow || over ? m.press : [],
				until: n && (struckNow || over) ? Math.min(n.at + n.len, to) - from : t - from + len,
				...(over && { held: true }), ...(bass && { bass: pulse!.bass ? bass.bass : bass.chord }), ...(struckNow && n.lyric && { lyric: n.lyric })
			};
		});
		const { len, beat, repeatStart, repeatEnd, end, ending } = b;
		return { slots, len, from: b.from, beat, full, ...(repeatStart && { repeatStart }), ...(repeatEnd && { repeatEnd }), ...(end && { end }), ...(ending && { ending }) };
	});
	return { bars, key: KEY_NAMES[best.key] ?? best.key, shift: best.by, made: made && changes.length > 0, swapped };
}

// ── mouth organ ────────────────────────────────────────────────────────────────────────────────────────────────────

/** The ten holes of a harmonica in C: [blow, draw]. */
const HOLES: [number, number][] = [[60, 62], [64, 67], [67, 71], [72, 74], [76, 77], [79, 81], [84, 83], [88, 86], [91, 89], [96, 93]];
/** `bend` is how many semitones the player bends the hole down; hole 0 is a note the instrument does not have. */
export type Blow = { hole: number; draw: boolean; bend?: number };
/** how far each hole bends down: the lower ones when drawn, the top three when blown */
const BENDS: [number, number][] = [[0, 1], [0, 2], [0, 3], [0, 1], [0, 0], [0, 1], [0, 0], [1, 0], [1, 0], [2, 0]];
export type HarpSlot = { at: number; len: number; blow: Blow | null; held?: boolean; lyric?: string; chord?: string };
export type Harp = { bars: { slots: HarpSlot[]; len: number; from: number; beat: number; full: number; repeatStart?: boolean; repeatEnd?: boolean; end?: boolean; ending?: string }[]; harp: string; bends: number; missing: number };
const HARPS = ['C', 'Des', 'D', 'Es', 'E', 'F', 'Fis', 'G', 'As', 'A', 'B', 'H'];

/** The tune on a mouth organ: which one to take, and the hole of each note. Notes it does not have are counted. */
export function harmonika(tune: Tune): Harp | null {
	const notes = struck(tune);
	if (!notes.length) return null;
	const holesOf = (midi: number): Blow | null => {
		for (let bend = 0; bend <= 3; bend++) for (const [i, [blow, draw]] of HOLES.entries()) {
			if (blow - bend === midi && bend <= BENDS[i]![0]) return { hole: i + 1, draw: false, ...(bend && { bend }) };
			if (draw - bend === midi && bend <= BENDS[i]![1]) return { hole: i + 1, draw: true, ...(bend && { bend }) };
		}
		return null;
	};
	let best: { cost: number; harp: number; by: number; bends: number; missing: number } | null = null;
	for (let harp = 0; harp < 12; harp++) for (const octave of [-24, -12, 0, 12, 24]) {
		const by = octave - harp;
		let missing = 0;
		let bends = 0;
		let cost = harp === 0 ? 0 : harp === 7 || harp === 9 || harp === 2 ? 0.05 : 0.15;
		for (const n of notes) {
			const h = holesOf(n.midi + by);
			if (!h) missing++;
			else { if (h.bend) bends++; cost += (Math.abs(h.hole - 5.5) > 2.5 ? 0.6 : 0) / notes.length; }
		}
		cost += ((missing * 5 + bends) / notes.length) * 12;
		if (!best || cost < best.cost) best = { cost, harp, by, bends, missing };
	}
	const { by, harp, bends, missing } = best!;
	const bars = tune.bars.map((b) => {
		const slots = b.notes.map((n): HarpSlot => ({
			at: n.at, len: n.len, blow: n.midi === null ? null : (holesOf(n.midi + by) ?? { hole: 0, draw: false }),
			...(n.held && { held: true }), ...(n.lyric && { lyric: n.lyric }), ...(b.chords.find((c) => c.at === n.at && chordOf(c.name)) && { chord: b.chords.find((c) => c.at === n.at && chordOf(c.name))!.name })
		}));
		const { len, from, beat, full, repeatStart, repeatEnd, end, ending } = b;
		return { slots, len, from, beat, full, ...(repeatStart && { repeatStart }), ...(repeatEnd && { repeatEnd }), ...(end && { end }), ...(ending && { ending }) };
	});
	return { bars, harp: HARPS[harp]!, bends, missing };
}

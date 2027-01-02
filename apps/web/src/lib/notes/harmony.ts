// Chord names as pitches, and chords for a tune that has none: the plain ones a folk song or a Mass song is played
// with, picked bar by bar so that they hold the melody's long notes and move the way songs do.
import { fifthsOf } from './edit.ts';
import type { Tune } from './tune.ts';

export type Chord = { name: string; root: number; tones: number[]; minor: boolean; bass: number };

const ROOT: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, H: 11, B: 10 };
const mod = (n: number) => ((n % 12) + 12) % 12;

/** "Am", "F#m7", "B" (B flat, as Akordy writes it), "G/H"; null for a word that is no chord. */
export function chordOf(name: string): Chord | null {
	const m = /^([A-H])(#|b|is|es)?((?:m(?!aj)|mi|min|maj|dim|aug|sus|add|[-+°ø]|\d|[()#b])*)(?:\/([A-H])(#|b)?)?$/.exec(name.trim().replace(/\s+/g, ''));
	if (!m) return null;
	const shift = (a?: string) => (a === '#' || a === 'is' ? 1 : a === 'b' || a === 'es' ? -1 : 0);
	// "Bb" is B flat too, written the English way
	const pc = (l: string, a?: string) => (l === 'B' && a === 'b' ? 10 : mod(ROOT[l]! + shift(a)));
	const root = pc(m[1]!, m[2]);
	const q = m[3]!;
	const minor = /^(m(?!aj)|mi|min|-)/.test(q);
	const steps = /^(dim|°)/.test(q) ? [0, 3, 6] : /^ø|m7b5/.test(q) ? [0, 3, 6, 10] : /^(aug|\+)/.test(q) ? [0, 4, 8] : /sus2/.test(q) ? [0, 2, 7] : /sus/.test(q) ? [0, 5, 7] : [0, minor ? 3 : 4, 7];
	if (/maj/.test(q)) steps.push(11);
	else if (/(^|[^#b\d])(7|9|11|13)/.test(q) && steps.length < 4) steps.push(10);
	else if (/6/.test(q)) steps.push(9);
	return { name, root, tones: steps.map((s) => mod(root + s)), minor, bass: m[4] ? pc(m[4], m[5]) : root };
}

export const SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'B', 'H'];
export const FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'B', 'H'];

/** A chord's name moved by semitones, in the way Akordy writes it. */
export function moveChord(name: string, by: number): string {
	if (!by) return name;
	const c = chordOf(name);
	if (!c) return name;
	const names = mod(by) && /b(?!5)|es/.test(name) ? FLAT : SHARP;
	const rest = name.trim().replace(/^[A-H](?:#|b|is|es)?/, '').replace(/\/.*$/, '');
	return names[mod(c.root + by)] + rest + (/\//.test(name) ? '/' + names[mod(c.bass + by)] : '');
}

const isMinor = (key: string) => /^[A-G][#b]?(m(?!aj|ix)|min)/.test(key);
const tonicOf = (key: string) => mod(fifthsOf(key) * 7 + (isMinor(key) ? 9 : 0));

type Slot = { bar: number; at: number; len: number; weight: number[] };

/** The tune with chords: its own when it has them, else made up. `made` says which. */
export function withChords(tune: Tune): { tune: Tune; made: boolean } {
	if (tune.bars.some((b) => b.chords.some((c) => chordOf(c.name)))) {
		return { made: false, tune: { ...tune, bars: tune.bars.map((b) => ({ ...b, chords: b.chords.filter((c) => chordOf(c.name)) })) } };
	}
	const tonic = tonicOf(tune.key);
	const minor = isMinor(tune.key);
	const flats = fifthsOf(tune.key) < 0;
	const say = (pc: number) => (flats ? FLAT : SHARP)[mod(pc)]!;
	// how far each chord is from home: the three main ones are free
	const list = (minor
		? [[0, 'm', 0], [5, 'm', 0.3], [7, '', 0.3], [10, '', 0.9], [3, '', 0.9], [8, '', 1.1]]
		: [[0, '', 0], [5, '', 0.2], [7, '', 0.2], [2, 'm', 1.1], [9, 'm', 1]]) as [number, string, number][];
	const chords = list.map(([step, q, price]) => ({ ...chordOf(say(tonic + step) + q)!, price, step }));

	const slots: Slot[] = [];
	tune.bars.forEach((b, bar) => {
		// a 4/4 bar may change in its middle, a shorter one keeps one chord
		const half = b.full >= 4 * 840 && b.beat === 840 && b.len === b.full ? b.full / 2 : 0;
		for (const at of half ? [0, half] : [0]) slots.push({ bar, at, len: half || b.len, weight: new Array(12).fill(0) });
		for (const n of b.notes) {
			if (n.midi === null) continue;
			const s = slots.findLast((x) => x.bar === bar && x.at <= n.at)!;
			// a note on the beat says more about the chord than one passing between beats
			s.weight[mod(n.midi)] += n.len * ((b.from + n.at) % b.beat === 0 ? 1.5 : 0.7) * (n.at === 0 ? 1.4 : 1);
		}
	});
	const fit = (s: Slot, c: (typeof chords)[number]) => {
		const all = s.weight.reduce((a, b) => a + b, 0);
		if (!all) return c.price * 0.3;
		const hit = c.tones.reduce((a, t) => a + s.weight[t]!, 0);
		return (1 - hit / all) * 3 + c.price * 0.5;
	};
	let costs = chords.map((c) => fit(slots[0]!, c) + (c.step ? 0.8 : 0));
	const back: number[][] = [];
	slots.slice(1).forEach((s, k) => {
		const lastOne = k === slots.length - 2;
		const from: number[] = [];
		costs = chords.map((c, j) => {
			let best = Infinity;
			let at = 0;
			costs.forEach((v, i) => {
				const move = i === j ? 0 : s.at ? 0.75 : 0.3;
				// the dominant goes home, not to the subdominant
				const odd = chords[i]!.step === 7 && c.step === 5 ? 0.5 : 0;
				if (v + move + odd < best) { best = v + move + odd; at = i; }
			});
			from[j] = at;
			return best + fit(s, c) + (lastOne && c.step ? 1.5 : 0);
		});
		back.push(from);
	});
	let at = costs.indexOf(Math.min(...costs));
	const path = [at];
	for (const from of back.reverse()) path.unshift((at = from[at]!));
	const bars = tune.bars.map((b) => ({ ...b, chords: [] as { at: number; name: string }[] }));
	slots.forEach((s, i) => { if (i === 0 || path[i] !== path[i - 1]) bars[s.bar]!.chords.push({ at: s.at, name: chords[path[i]!]!.name }); });
	return { made: true, tune: { ...tune, bars } };
}

// A recording's sung melody as ABC. spevnik-audio on asus gives the raw material: the notes a singing model heard, the
// words with their times, the beats, the chords. Here they become a written tune: one line, each syllable on its note,
// lengths on the beat, bars where the chords change, the first verse with its refrain, chords above in Slovak names.
import { PC, fifthsOf, pitchText, signature } from './edit.ts';

export type Melody = {
	/** [start s, end s, pitch as MIDI, not rounded] */
	notes: [number, number, number, ...number[]][];
	/** beat times in seconds */
	beats: number[];
	tempo: number;
	/** major key root from the chord analysis, e.g. "F" */
	key: string;
	/** [start s, end s, chord name in English notation, "N" for none] */
	chords: [number, number, string][];
	/** the words as heard: [start s, end s, word, certainty] */
	words?: [number, number, string, ...number[]][];
	/** the same words corrected, as ChordPro with its sections */
	text?: string;
};

const mod = (n: number) => ((n % 12) + 12) % 12;
const rootOf = (name: string): number | null => {
	const m = /^([A-H])([#b]?)/.exec(name);
	return m ? mod((m[1] === 'H' ? 11 : PC[m[1]!]!) + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0)) : null;
};
const minorName = (name: string) => /^[A-H][#b]?m(?!aj)/.test(name);

// ── words ──────────────────────────────────────────────────────────────────────────────────────────────────────────

const VOWEL = 'aáäeéěiíoóôuúůyý';
const NUCLEUS = new RegExp(`ia|ie|iu|ou|au|[${VOWEL}]|(?<![${VOWEL}])[rŕlĺ](?![${VOWEL}])`, 'giu');
/** Consonants that stay together at the start of a syllable. */
const TOGETHER = /^(ch|dz|dž|st|šť|sť|št|[bcčdďfghkpstťvz][rlrřľ]|s[kpt][rlv]?|[ksšstz]v|kn|hn|zn|sn)$/iu;

/** A Slovak or Czech word in syllables: "zmizela" → zmi, ze, la. */
export function syllables(word: string): string[] {
	const nuclei = [...word.matchAll(NUCLEUS)].map((m) => ({ at: m.index, end: m.index + m[0].length }))
		// a consonant r or l is a syllable only between consonants: "vlk", not "pre"
		.filter((n) => !/^[rŕlĺ]$/i.test(word.slice(n.at, n.end)) || (n.at > 0 && /\p{L}/u.test(word[n.at - 1]!) && /\p{L}/u.test(word[n.end] ?? '')));
	if (nuclei.length < 2) return [word];
	const cuts = nuclei.slice(1).map((n, i) => {
		const from = nuclei[i]!.end;
		const between = word.slice(from, n.at);
		if (between.length < 2) return from;
		for (let k = Math.max(0, between.length - 3); k < between.length - 1; k++) if (TOGETHER.test(between.slice(k)) && (k > 0 || between.length === 2 && /ch|dz|dž/i.test(between))) return from + k;
		return n.at - 1;
	});
	return [0, ...cuts].map((c, i) => word.slice(c, cuts[i] ?? word.length));
}

const NUCLEUS_ONE = new RegExp(`[${VOWEL}]|\\p{L}[rlŕĺ]\\p{L}`, 'iu');
const fold = (s: string) => s.normalize('NFD').replace(/[^\p{L}\d]/gu, '').toLowerCase();
type Word = { s: number; e: number; w: string };

/** Without „pam pam da da“: four such words in a row are an instrument's part hummed, or what the listening model makes
 * up where nobody sings. A „la la“ of the song itself is shorter, or stays when there are no other words. */
function withoutHum<T>(words: T[], say: (w: T) => string): T[] {
	const hum = words.map((w) => /^(da|dam|badam|dada|ta|tam|pa|pam|pada|padam|ba|bam|tu|du|dum|tra|la|na|lala|nana|hm+|mm+|uh|oh|ooh?|o|a|aa+|ej|hej)$/.test(fold(say(w))));
	const out = words.filter((_, i) => {
		let a = i, b = i;
		while (a > 0 && hum[a - 1]) a--;
		while (b + 1 < hum.length && hum[b + 1]) b++;
		return !hum[i] || b - a < 3;
	});
	return out.length >= 8 ? out : words;
}

const CHORD_NAME = /^[|/:(]*[A-H](is|es|s|#|b)?(m|mi|maj|dim|sus|add)?\d*(\/[A-H][#b]?)?[|/:)]*$/;

/** How alike two words are, 0 to 1: letters in common in order. */
function alike(a: string, b: string): number {
	if (a === b) return 1;
	let row = new Array<number>(b.length + 1).fill(0);
	for (const x of a) {
		const next = [0];
		for (let j = 1; j <= b.length; j++) next[j] = x === b[j - 1] ? row[j - 1]! + 1 : Math.max(row[j]!, next[j - 1]!);
		row = next;
	}
	return (2 * row[b.length]!) / Math.max(1, a.length + b.length);
}

/** The corrected text's words with the times of the heard ones, up to the end of the first refrain (or first verse), and
 * when the singer goes on with what comes after them. */
function sungWords(m: Melody, notes: Sung[]): { words: Word[]; until: number } {
	const heard: Word[] = withoutHum((m.words ?? []).map(([s, e, w]) => ({ s, e, w })), (w) => w.w);
	if (!m.text || !heard.length) return { words: heard, until: Infinity };
	const sections: { refrain: boolean; words: string[] }[] = [];
	for (const line of m.text.split('\n')) {
		const label = /^\s*(®|R|Ref\w*)\s*\d*\s*[:.]/i.test(line);
		if (!line.trim()) { if (sections.at(-1)?.words.length) sections.push({ refrain: false, words: [] }); continue; }
		if (label && sections.at(-1)?.words.length) sections.push({ refrain: false, words: [] });
		if (!sections.length) sections.push({ refrain: false, words: [] });
		const now = sections.at(-1)!;
		if (label) now.refrain = true;
		const words = line.replace(/\[([^\]]*)\]/g, (_, x: string) => (x.endsWith('?') ? x.slice(0, -1) : '')).replace(/^\s*(\d+\.|®\s*\d*:?|R\s*\d*[:.]|\w+:)\s*/i, '').split(/\s+/).filter((w) => fold(w));
		// a line of nothing but chord names is an intro
		if (words.length && words.every((w) => CHORD_NAME.test(w))) continue;
		now.words.push(...words);
	}
	for (const s of sections) s.words = withoutHum(s.words, (w) => w).filter((w, _, all) => all.length > 7 || !/^(pam|badam|da)$/.test(fold(w)));
	const real = sections.filter((s) => s.words.length > 2);
	const refrain = real.findIndex((s) => s.refrain);
	const upTo = real.slice(0, refrain >= 0 && refrain < 3 ? refrain + 1 : 1);
	if (upTo.reduce((a, s) => a + s.words.length, 0) < 8) upTo.push(...real.slice(upTo.length, upTo.length + 1));
	const wanted = upTo.flatMap((s) => s.words);
	const all = real.flatMap((s) => s.words);

	// align the whole text with what was heard, so a repeated line does not pull a word to a later verse
	const A = all.map(fold);
	const B = heard.map((h) => fold(h.w));
	const best = Array.from({ length: A.length + 1 }, () => new Float64Array(B.length + 1));
	for (let i = 1; i <= A.length; i++) for (let j = 1; j <= B.length; j++) {
		const like = alike(A[i - 1]!, B[j - 1]!);
		best[i]![j] = Math.max(best[i - 1]![j]!, best[i]![j - 1]!, best[i - 1]![j - 1]! + (like >= 0.5 ? like : 0));
	}
	const at: (number | null)[] = new Array(A.length).fill(null);
	for (let i = A.length, j = B.length; i > 0 && j > 0;) {
		if (best[i]![j] === best[i - 1]![j]) i--;
		else if (best[i]![j] === best[i]![j - 1]) j--;
		else { at[--i] = --j; }
	}
	const out: Word[] = [];
	for (let i = 0; i < wanted.length; i++) {
		const j = at[i];
		if (j !== null && j !== undefined) { out.push({ s: heard[j]!.s, e: heard[j]!.e, w: wanted[i]! }); continue; }
		// words that were not heard lie on the notes sung before the next one that was
		let k = i;
		while (k < wanted.length && (at[k] === null || at[k] === undefined)) k++;
		if (k < wanted.length) {
			const from = out.at(-1)?.e ?? 0;
			const to = heard[at[k]!]!.s;
			const parts = wanted.slice(i, k).map((w) => syllables(w).length);
			const need = parts.reduce((a, v) => a + v, 0);
			let free = notes.filter((n) => n.s > from - 0.05 && n.s < to - 0.05);
			if (!out.length) free = free.slice(-Math.ceil(need * 1.1));
			if (free.length >= need * 0.6) {
				let done = 0;
				const note = (q: number) => free[Math.min(free.length - 1, Math.floor((q * free.length) / need))]!;
				for (let q = i; q < k; q++) { out.push({ s: note(done).s, e: Math.max(note(done).s + 0.1, note(done + parts[q - i]! - 1).e), w: wanted[q]! }); done += parts[q - i]!; }
			}
		}
		i = k - 1;
	}
	const last = at.slice(0, wanted.length).findLast((j) => j !== null);
	return out.length >= wanted.length / 2 ? { words: out, until: heard[(last ?? Infinity) + 1]?.s ?? Infinity } : { words: heard, until: Infinity };
}

// ── pitches ────────────────────────────────────────────────────────────────────────────────────────────────────────

type Sung = { s: number; e: number; p: number; text?: string; slur?: boolean };

/** One line from what was heard: in tune, without jumps of an octave the singer did not make. */
function line(m: Melody): Sung[] {
	const sorted = m.notes.filter((n) => n[1] - n[0] >= 0.05).sort((a, b) => a[0] - b[0]);
	const out: Sung[] = [];
	for (const [s, e, p] of sorted) {
		const last = out.at(-1);
		if (last && s < last.e - 0.03) { if (e - s > last.e - last.s && s - last.s < 0.05) out[out.length - 1] = { s, e, p }; else last.e = Math.max(last.s + 0.05, s); if (e - s <= 0.05) continue; if (s - last.s < 0.05) continue; }
		out.push({ s, e, p });
	}
	// a guitar tuned low or a slowed recording moves every note by the same part of a semitone
	let x = 0, y = 0;
	for (const n of out) { const a = 2 * Math.PI * n.p; const w = Math.min(0.6, n.e - n.s); x += Math.cos(a) * w; y += Math.sin(a) * w; }
	const off = Math.atan2(y, x) / (2 * Math.PI);
	for (const n of out) n.p -= off;
	out.forEach((n, i) => {
		const near = out.slice(Math.max(0, i - 5), i).concat(out.slice(i + 1, i + 6)).map((v) => v.p).sort((a, b) => a - b);
		const mid = near[near.length >> 1];
		if (mid === undefined) return;
		while (n.p - mid > 9.5) n.p -= 12;
		while (mid - n.p > 9.5) n.p += 12;
	});
	return out;
}

/** `t` is a guess from the letters; within its word (from `lo` to `hi`) a syllable may be anywhere after the one before. */
type Syllable = { t: number; lo: number; hi: number; end: number; text: string };

function sylls(words: Word[]): Syllable[] {
	return words.flatMap((w) => {
		const parts = syllables(w.w);
		// "v lese": a word without a vowel is sung with the next one
		const all = w.w.length || 1;
		let done = 0;
		return parts.map((text, k) => {
			const t = w.s + ((w.e - w.s) * done) / all;
			done += text.length;
			return { t, lo: k ? w.s + k * 0.08 : t, hi: k ? w.e : t, end: w.e, text: text + (k < parts.length - 1 ? '-' : '') };
		});
	}).reduce<Syllable[]>((out, y) => {
		const last = out.at(-1);
		if (last && !NUCLEUS_ONE.test(last.text) && /^\p{L}+$/u.test(last.text)) { out[out.length - 1] = { ...y, t: last.t, lo: last.lo, text: `${last.text}~${y.text}` }; return out; }
		return [...out, y];
	}, []);
}

/** Every syllable gets its note, found for the whole song at once: the words' times are rough, their order is not.
 * What is left over joins the note before (one pitch), is a slur (another pitch) or, where nobody sings, is dropped. */
function withWords(notes: Sung[], { words, until }: { words: Word[]; until: number }): Sung[] {
	const syl = sylls(words);
	if (!syl.length || !notes.length) return notes;
	const from = syl[0]!.t - 1.5, to = syl.at(-1)!.end + 1.5;
	const N = notes.filter((n) => n.e > from && n.s < Math.min(to, until - 0.05));
	const S = syl.length, M = N.length;
	const near = (i: number, j: number) => {
		const y = syl[i]!, s = N[j]!.s;
		const d = Math.max(0, y.lo - s, s - y.hi);
		return Math.min(d, 0.3) * 2 + Math.max(0, d - 0.3) * 5 + Math.min(1, Math.abs(s - y.t)) * 0.25;
	};
	const same = (j: number) => j > 0 && N[j]!.s - N[j - 1]!.e < 0.12 && Math.abs(N[j]!.p - N[j - 1]!.p) < 0.7;
	const spare = (j: number) => (same(j) ? 0.3 : 0.4) + Math.min(0.5, N[j]!.e - N[j]!.s) * 0.8;
	const NONE = 0.95;
	const D = Array.from({ length: S + 1 }, () => new Float64Array(M + 1).fill(Infinity));
	const B = Array.from({ length: S + 1 }, () => new Uint8Array(M + 1));
	D[0]![0] = 0;
	for (let i = 0; i <= S; i++) for (let j = 0; j <= M; j++) {
		const put = (v: number, how: number) => { if (v < D[i]![j]!) { D[i]![j] = v; B[i]![j] = how; } };
		if (i && j) put(D[i - 1]![j - 1]! + near(i - 1, j - 1), 1);
		// notes before the first word cost nothing
		if (j) put(D[i]![j - 1]! + (i ? spare(j - 1) : 0.05), 2);
		if (i) put(D[i - 1]![j]! + NONE, 3);
	}
	const how: { kind: number; i: number; j: number }[] = [];
	for (let i = S, j = M; i || j;) { const kind = B[i]![j]!; how.unshift({ kind, i: i - 1, j: j - 1 }); if (kind !== 2) i--; if (kind !== 3) j--; }
	const out: Sung[] = [];
	let now: Syllable | null = null;
	for (const { kind, i, j } of how) {
		const last = out.at(-1);
		if (kind === 1) { now = syl[i]!; out.push({ ...N[j]!, text: now.text }); }
		else if (kind === 2) {
			const n = N[j]!;
			if (!last || n.s - last.e > 0.2 || (now && n.s > now.end + 0.5)) continue;
			if (Math.abs(n.p - last.p) < 0.7 || n.e - n.s < 0.14) {
				// a short slide into the note is part of it; the longer half says the pitch
				if (Math.abs(n.p - last.p) >= 0.7 && last.e - last.s < 0.14) last.p = n.p;
				last.e = n.e;
			} else out.push({ ...n, slur: true });
		} else {
			now = syl[i]!;
			// no note was heard for it: it takes the end of a long one, else it is sung with the syllable before
			if (last && last.e - last.s > 0.3 && now.t > last.s) { const cut = Math.min(Math.max(now.t, last.s + 0.14), last.e - 0.14); out.push({ s: cut, e: last.e, p: last.p, text: now.text }); last.e = cut; }
			else if (last?.text) last.text = last.text.replace(/-$/, '') + (last.text.endsWith('-') ? '' : '~') + now.text;
		}
	}
	return out;
}

// ── key ────────────────────────────────────────────────────────────────────────────────────────────────────────────

const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
const NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const MINOR_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];

/** The key of the tune, from its notes and its chords together: "Dm". */
export function abcKey(m: Melody, notes: { s: number; e: number; p: number }[] = line(m)): string {
	const sung = new Array<number>(12).fill(0);
	for (const n of notes) sung[mod(Math.round(n.p))]! += n.e - n.s;
	const all = sung.reduce((a, b) => a + b, 0) || 1;
	const named = m.chords.filter((c) => rootOf(c[2]) !== null);
	const time = named.reduce((a, c) => a + c[1] - c[0], 0) || 1;
	const major = rootOf(m.key);
	const score = (tonic: number, minor: boolean) => {
		const profile = minor ? MINOR : MAJOR;
		const scale = minor ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11];
		let v = sung.reduce((a, w, pc) => a + (w / all) * profile[mod(pc - tonic)]!, 0);
		for (const c of named) {
			const root = mod(rootOf(c[2])! - tonic);
			const home = root === 0 && minorName(c[2]) === minor;
			v += ((c[1] - c[0]) / time) * (home ? 2.5 : scale.includes(root) ? 0.6 : -1.5);
		}
		for (const c of [named[0], named.at(-1)]) if (c && rootOf(c[2]) === tonic && minorName(c[2]) === minor) v += 0.5;
		if (major !== null && mod(tonic + (minor ? 3 : 0)) === major) v += 0.8;
		return v;
	};
	let best = { name: 'C', v: -Infinity };
	for (let t = 0; t < 12; t++) for (const minor of [false, true]) {
		const v = score(t, minor);
		if (v > best.v) best = { v, name: minor ? MINOR_NAMES[t]! + 'm' : NAMES[t]! };
	}
	return best.name;
}

/** The pitch written: the nearest one, but a tone between two goes to the one the key or the chord has. */
function tuned(p: number, key: string, chord: string | undefined): number {
	const minor = minorName(key);
	const tonic = rootOf(key)!;
	const scale = minor ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11];
	const root = chord ? rootOf(chord) : null;
	const tones = root === null ? [] : [root, root + (minorName(chord!) ? 3 : 4), root + 7].map(mod);
	const low = Math.floor(p);
	return [low - 1, low, low + 1, low + 2].reduce((best, c) => {
		const cost = (x: number) => Math.abs(p - x) + (tones.includes(mod(x)) ? -0.06 : scale.includes(mod(x - tonic)) ? 0 : 0.7);
		return cost(c) < cost(best) ? c : best;
	}, low);
}

// ── time ───────────────────────────────────────────────────────────────────────────────────────────────────────────

export type Meter = '4/4' | '3/4' | '2/4' | '6/8';
export const METERS: readonly Meter[] = ['4/4', '3/4', '2/4', '6/8'];

/** Seconds as beats, following the tracked ones: a sung song drifts from a fixed tempo. */
function beatAt(beats: number[], tempo: number, t: number): number {
	const step = beats.length > 1 ? (beats.at(-1)! - beats[0]!) / (beats.length - 1) : 60 / (tempo || 100);
	if (beats.length < 2 || t <= beats[0]!) return (t - (beats[0] ?? 0)) / step;
	if (t >= beats.at(-1)!) return beats.length - 1 + (t - beats.at(-1)!) / step;
	let lo = 0, hi = beats.length - 1;
	while (hi - lo > 1) { const k = (lo + hi) >> 1; if (beats[k]! <= t) lo = k; else hi = k; }
	return lo + (t - beats[lo]!) / (beats[hi]! - beats[lo]!);
}

const COST: Record<number, number[]> = { 4: [0, 0.3, 0.02, 0.3], 3: [0, 0.02, 0.02] };

/** Onsets on a grid of `parts` to a beat, each after the one before, moved as little as possible. */
function onGrid(at: number[], parts: number): { pos: number[]; cost: number } {
	const costs = COST[parts]!;
	const reach = 3;
	let prev: { pos: number; cost: number; back: number }[] = [];
	const all: (typeof prev)[] = [];
	at.forEach((a, i) => {
		const near = Math.round(a * parts);
		const now: typeof prev = [];
		for (let pos = near - reach; pos <= near + reach; pos++) {
			const own = ((a * parts - pos) / parts) ** 2 * 14 + costs[((pos % parts) + parts) % parts]!;
			if (!i) { now.push({ pos, cost: own, back: -1 }); continue; }
			let best = Infinity, back = -1;
			prev.forEach((p, k) => { const v = p.cost + (p.pos < pos ? 0 : p.pos === pos ? 4 : 50); if (v < best) { best = v; back = k; } });
			now.push({ pos, cost: best + own, back });
		}
		all.push(now);
		prev = now;
	});
	if (!all.length) return { pos: [], cost: 0 };
	let k = prev.reduce((b, p, j) => (p.cost < prev[b]!.cost ? j : b), 0);
	const cost = prev[k]!.cost;
	const pos: number[] = [];
	for (let i = all.length - 1; i >= 0; i--) { pos.unshift(all[i]![k]!.pos); k = all[i]![k]!.back; }
	return { pos, cost: cost / at.length };
}

// ── writing ────────────────────────────────────────────────────────────────────────────────────────────────────────

function spell(pc: number, key: string): { letter: string; acc: number } {
	const sig = signature(fifthsOf(key));
	const own = 'CDEFGAB'.split('').find((l) => mod(PC[l]! + (sig[l] ?? 0)) === pc);
	if (own) return { letter: own, acc: sig[own] ?? 0 };
	const natural = 'CDEFGAB'.split('').find((l) => PC[l] === pc);
	if (natural) return { letter: natural, acc: 0 };
	// the raised leading tone of a minor key is a sharp in flat keys too
	const flats = fifthsOf(key) < 0 && pc !== mod(rootOf(key)! + 11);
	const letter = 'CDEFGAB'.split('').find((l) => mod(PC[l]! + (flats ? -1 : 1)) === pc)!;
	return { letter, acc: flats ? -1 : 1 };
}
const NAME_SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'B', 'H'];
const NAME_FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'B', 'H'];

/** An English chord name as Akordy writes it: B is H, Bb is B. */
export function slovakChord(name: string, flats = false): string {
	const root = rootOf(name);
	return root === null ? name : (flats ? NAME_FLAT : NAME_SHARP)[root]! + name.replace(/^[A-H][#b]?/, '');
}

/** Lengths in sixteenths that one note can have, the longest first. */
const LENGTHS = [16, 12, 8, 6, 4, 3, 2, 1];
const lengthText = (n: number) => (n === 2 ? '' : n % 2 === 0 ? String(n / 2) : n === 1 ? '/' : `${n}/2`);

export type Written = { abc: string; meter: Meter };

/** The melody as an ABC tune, or null when nobody sings. `meter` is guessed from where the chords change. */
export function melodyToAbc(m: Melody, title: string, meter?: Meter): Written | null {
	const heard = line(m);
	let all = withWords(heard, sungWords(m, heard));
	// words heard only where nobody sings (a speech after the song) say nothing about the tune: it stays without them
	if (all.length < 4) all = withWords(heard, { words: [], until: Infinity });
	if (all.length < 4) return null;
	const key = abcKey(m, heard);
	const chordNow = (t: number) => m.chords.findLast((c) => c[0] <= t + 0.1 && rootOf(c[2]) !== null)?.[2];
	// a slow beat with most syllables on its quarters is counted twice as fast, so the tune is written in eighths
	const every = all.slice(1).map((n, i) => beatAt(m.beats, m.tempo, n.s) - beatAt(m.beats, m.tempo, all[i]!.s)).sort((a, b) => a - b);
	const quick = (every[every.length >> 1] ?? 1) < 0.37;
	const beats = quick ? m.beats.flatMap((b, i) => (i + 1 < m.beats.length ? [b, (b + m.beats[i + 1]!) / 2] : [b])) : m.beats;
	const at = (t: number) => beatAt(beats, quick ? m.tempo * 2 : m.tempo, t);

	// two or three to a beat: 6/8 when thirds of a beat explain the onsets clearly better
	const raw = all.map((n) => at(n.s));
	// singers come a little before or after the beat, the whole song alike
	const best = (parts: number) => [-0.2, -0.15, -0.1, -0.05, 0, 0.05, 0.1].map((lag) => ({ lag, ...onGrid(raw.map((a) => a + lag), parts) })).reduce((a, b) => (b.cost < a.cost ? b : a));
	const straight = best(4);
	const thirds = best(3);
	const onsets = raw;
	// 6/8 asked for while the tracked beat is a quarter: the bar is three of them
	const three = meter ? meter === '6/8' && thirds.cost < straight.cost : thirds.cost < straight.cost * 0.6 && straight.cost - thirds.cost > 0.03;
	const parts = three ? 3 : 4;
	const grid = three ? thirds : straight;
	/** sixteenths of the page in one step of the grid */
	const step = three ? 2 : 1;

	// the bar: chords change on its first beat, and the singer's long notes start there
	const from = Math.floor(onsets[0]!) - 8;
	const changes = m.chords.filter((c, i) => i && c[2] !== m.chords[i - 1]![2] && rootOf(c[2]) !== null).map((c) => Math.round(at(c[0])))
		.filter((b) => b >= from && b <= onsets.at(-1)! + 4);
	const strong = (beats: number, phase: number) => {
		const on = (b: number) => (((b - phase) % beats) + beats) % beats === 0;
		const c = changes.length ? changes.filter(on).length / changes.length : 0;
		const long = all.map((n, i) => ({ b: grid.pos[i]! / parts, len: Math.min(2, (all[i + 1] ? at(all[i + 1]!.s) : at(n.e)) - at(n.s)) })).filter((n) => Number.isInteger(n.b));
		const sum = long.reduce((a, n) => a + n.len, 0) || 1;
		return c + (0.5 * long.filter((n) => on(n.b)).reduce((a, n) => a + n.len, 0)) / sum;
	};
	const sizes = meter ? [{ '4/4': 4, '3/4': 3, '2/4': 2, '6/8': three ? 2 : 3 }[meter]] : three ? [2] : [4, 3];
	let bar = { beats: sizes[0]!, phase: 0, v: -Infinity };
	for (const beats of sizes) for (let phase = 0; phase < beats; phase++) {
		// by chance a third of the changes would fall on one in 3/4, a quarter in 4/4
		const v = strong(beats, phase) - 1.5 / beats;
		if (v > bar.v + 0.02) bar = { beats, phase, v };
	}
	const written: Meter = meter ?? (three ? '6/8' : bar.beats === 3 ? '3/4' : '4/4');
	const full = bar.beats * parts;

	// notes in grid steps from the first bar line at or before the first note
	const zero = Math.floor((grid.pos[0]! - bar.phase * parts) / full) * full + bar.phase * parts;
	const notes: { at: number; len: number; midi: number; text?: string; slur?: boolean }[] = [];
	all.forEach((n, i) => {
		const pos = grid.pos[i]! - zero;
		if (notes.length && notes.at(-1)!.at >= pos) return;
		notes.push({ at: pos, len: 0, midi: tuned(n.p, key, chordNow(n.s)), ...(n.text && { text: n.text }), ...(n.slur && { slur: true }) });
	});
	notes.forEach((n, i) => {
		const src = all.find((_, k) => grid.pos[k]! - zero === n.at)!;
		const next = notes[i + 1]?.at ?? Math.ceil((n.at + 1) / full) * full;
		const own = Math.max(1, Math.round((at(src.e) - at(src.s)) * parts));
		// a gap under a beat is a breath, not a rest
		n.len = next - (n.at + own) <= parts ? next - n.at : own;
		if (n.len > 1 && n.len < next - n.at && (n.at + n.len) % 2 && !three) n.len++;
	});
	// written where the treble staff has it: a man sings an octave lower
	const mid = notes.map((n) => n.midi).sort((a, b) => a - b)[notes.length >> 1]!;
	const lift = mid < 60 ? 12 * Math.ceil((60 - mid) / 12) : mid > 79 ? -12 : 0;
	for (const n of notes) n.midi += lift;

	const total = Math.ceil((notes.at(-1)!.at + notes.at(-1)!.len) / full) * full;
	const flats = fifthsOf(key) < 0;
	const chordAt = new Map<number, string>();
	let last = '';
	for (const [s, , name] of m.chords) {
		if (rootOf(name) === null) continue;
		const pos = Math.round(at(s)) * parts - zero;
		const said = slovakChord(name, flats);
		if (pos >= total) break;
		if (pos <= 0) { chordAt.set(0, said); last = said; continue; }
		if (said === last) continue;
		chordAt.set(pos, said);
		last = said;
	}
	const first = notes[0]!.at;
	const sig = signature(fifthsOf(key));
	const beam = three ? 3 : meter === '6/8' ? 6 : parts;
	const rowsOf: string[] = [];
	const wordsOf: string[] = [];
	let row = '', sung: string[] = [], carried: Record<string, number> = {};
	let i = 0;
	let t = first >= full / 2 ? first : 0;
	if (t) { const c = chordAt.get(0); if (c && ![...chordAt.keys()].some((k) => k > 0 && k <= t)) chordAt.set(t, c); }
	while (t < total) {
		while (i < notes.length && notes[i]!.at + notes[i]!.len <= t) i++;
		const n = notes[i] && notes[i]!.at <= t ? notes[i]! : null;
		let u = n ? n.at + n.len : (notes[i]?.at ?? total);
		u = Math.min(u, (Math.floor(t / full) + 1) * full, total);
		for (const c of chordAt.keys()) if (c > t && c < u) u = c;
		const chord = chordAt.get(t);
		let left = (u - t) * step;
		const pieces: number[] = [];
		while (left > 0) { const l = LENGTHS.find((x) => x <= left)!; pieces.push(l); left -= l; }
		let token = '';
		if (!n) token = pieces.map((l) => 'z' + lengthText(l)).join('');
		else {
			const { letter, acc } = spell(mod(n.midi), key);
			const octave = Math.floor((n.midi - acc) / 12) - 1;
			const id = letter + octave;
			const mark = (carried[id] ?? sig[letter] ?? 0) === acc ? '' : acc === 1 ? '^' : acc === -1 ? '_' : '=';
			carried[id] = acc;
			const goes = n.at + n.len > u;
			token = pieces.map((l, k) => (k ? '' : mark) + pitchText(letter, octave) + lengthText(l) + (k < pieces.length - 1 || goes ? '-' : '')).join('');
			// a held note takes no syllable of its own in ABC, but each written piece does
			pieces.forEach((_, k) => sung.push(k === 0 && n.at === t ? (n.text ? n.text.replace(/-(?=.)/g, '\\-') : n.slur ? '_' : '*') : '_'));
		}
		if (t % full && t % beam === 0) row += ' ';
		row += (chord ? `"${chord}"` : '') + token;
		t = u;
		if (t % full === 0) {
			carried = {};
			const bars = t / full;
			row += t >= total ? '|]' : '|';
			if (bars % 4 === 0 || t >= total) {
				rowsOf.push(row);
				wordsOf.push(sung.join(' '));
				row = '';
				sung = [];
			}
		}
	}
	const hasWords = notes.some((n) => n.text);
	const body = rowsOf.flatMap((r, k) => [r, ...(hasWords && /[^*_ ]/.test(wordsOf[k]!) ? [`w: ${wordsOf[k]}`] : [])]);
	const pace = Math.round(beats.length > 1 ? (60 * (beats.length - 1)) / (beats.at(-1)! - beats[0]!) : m.tempo);
	const tempo = three ? `3/8=${pace}` : `1/4=${pace}`;
	return { meter: written, abc: ['X:1', `T:${title}`, `M:${written}`, 'L:1/8', `Q:${tempo}`, `K:${key}`, ...body].join('\n') + '\n' };
}

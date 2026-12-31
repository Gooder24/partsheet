// Premietanie: what a screen (plátno) shows and what the tablet that runs it sees. Shared by the server, the
// screen's page and the controller, so all three walk a song the same way.
import type { Step } from './slides.ts';

/** Where the screen is: `song` is the place in the program (-1 without one), `step` the press of Ďalej within the
 *  song: -1 before its first slide (the song is ready, the screen shows no words), its length after its last one. */
export type Pos = { song: number; step: number };
export type Background = 'cierna' | 'obrazok' | 'video' | 'kamera';
/** `tma` darkens the background under the words, 0 to 80 percent; `pismo` scales the words, 60 to 100 percent. */
export type Look = { bg: Background; url: string; tma: number; pismo: number };
/** `id` is a song's; below zero it is a hymn's number in the JKS or a prayer, which have no page and no slides to fix. */
export type ProgSong = { id: number; title: string; artist: string | null; steps: Step[]; drafted: boolean; problems: string[] };
export type Stav = {
	name: string;
	/** false until someone signed in took the screen over with its code */
	claimed: boolean;
	/** grows with every change, so an older message never overwrites a newer one */
	rev: number;
	/** grows when the program or a song's slides change: then the songs are fetched again */
	prog: number;
	/** grows when a song of the program is played in another key: only the chords are fetched again, the words stay */
	ton?: number;
	/** the songbook the program was loaded from, as a title */
	from: string | null;
	queue: number[];
	pos: Pos;
	/** the words are hidden, the place in the song stays */
	blank: boolean;
	look: Look;
	/** how many screens show this plátno right now */
	outputs: number;
	/** the musicians' address of this plátno, which only reads (/platno/<hra>/hudobnik); null while it waits for someone */
	hra: string | null;
	/** the place this plátno belongs to, null for one that is nobody's place (claimed by its code alone) */
	miesto: { id: number; meno: string } | null;
	/** the one device that projects at the place; another that was it before says so and waits */
	zariadenie: Zariadenie | null;
	/** the songbook or programme it is loaded with, null once someone changed the songs by hand */
	kniha: number | null;
	/** a waiting screen was given to a place: it goes to this plátno and projects there */
	presun?: string;
};
/** `kedy`: when it became the projector, in ms. */
export type Zariadenie = { id: string; meno: string; kedy?: number };
/** Everything the plátno of a place can be loaded with, kept in the device that projects (premietanie.svelte.ts). */
export type Zasoba = { knihy: { id: number; name: string; kedy: string | null; ids: number[] }[]; piesne: Record<number, ProgSong> };
export type Layout = 'plne' | 'dole' | 'kapela';
export const LAYOUTS: { id: Layout; label: string; hint: string }[] = [
	{ id: 'plne', label: 'Plátno', hint: 'Slová na stred celej obrazovky' },
	{ id: 'dole', label: 'Pás dole', hint: 'Slová v dolnej tretine, nad kamerou alebo videom' },
	{ id: 'kapela', label: 'Pre kapelu', hint: 'Sekcia, slová a čo ide ďalej, aj pri medzihre' }
];
export const isLayout = (s: string | null | undefined): s is Layout => LAYOUTS.some((l) => l.id === s);

export const DEFAULT_LOOK: Look = { bg: 'cierna', url: '', tma: 35, pismo: 100 };

/** How much of the screen the words may take, and the size they never exceed (a short song is not shouted). */
export const BOX: Record<Layout, { w: number; h: number; cap: number }> = { plne: { w: 0.9, h: 0.84, cap: 0.115 }, dole: { w: 0.92, h: 0.29, cap: 0.072 }, kapela: { w: 0.92, h: 0.42, cap: 0.085 } };
export const LINE = 1.22;
/** The size of the words in px on a screen `w` × `h`: the longest line and the most lines of the song fit, so the size
 *  does not jump between its slides. `widthOf` is the width of a text per px of font size, null until the face loaded;
 *  `pismo` is the look's scale in percent. */
export function wordSize(song: ProgSong | undefined, widthOf: ((text: string) => number) | null, w: number, h: number, layout: Layout, pismo = 100): number {
	const box = BOX[layout];
	const cap = h * box.cap;
	if (!song || !widthOf || !w || !h) return cap;
	let widest = 0;
	let most = 1;
	for (const s of song.steps) {
		most = Math.max(most, s.lines.length);
		for (const l of s.lines) widest = Math.max(widest, widthOf(l));
	}
	if (!widest) return cap;
	return Math.floor(Math.min(cap, (w * box.w) / widest, (h * box.h) / (most * LINE)) * (pismo / 100));
}

const stepsAt = (program: ProgSong[], song: number) => program[song]?.steps.length ?? 0;

/** One press of Ďalej: the next slide, after the last one the next song made ready, at the very end no words. */
export function nextPos(program: ProgSong[], pos: Pos): Pos {
	if (pos.song < 0) return program.length ? { song: 0, step: -1 } : pos;
	const n = stepsAt(program, pos.song);
	if (pos.step < n - 1) return { song: pos.song, step: pos.step + 1 };
	if (pos.song < program.length - 1) return { song: pos.song + 1, step: -1 };
	return { song: pos.song, step: n };
}

/** One press of Späť: the slide before, from a song made ready the last slide of the song before it. */
export function prevPos(program: ProgSong[], pos: Pos): Pos {
	if (pos.song < 0) return pos;
	if (pos.step > -1) return { song: pos.song, step: Math.min(pos.step, stepsAt(program, pos.song)) - 1 };
	if (pos.song > 0) return { song: pos.song - 1, step: stepsAt(program, pos.song - 1) - 1 };
	return pos;
}

/** Which song a place in the program is, so that it is found again when the order changes: its id and, as a song or
 *  a prayer can be there more times, which of them it is. */
export type Kopia = { id: number; n: number; z: number };
const miesta = (queue: number[], id: number) => queue.flatMap((x, i) => (x === id ? [i] : []));
export function kopia(queue: number[], song: number): Kopia | undefined {
	const id = queue[song];
	if (id === undefined) return undefined;
	const kde = miesta(queue, id);
	return { id, n: kde.indexOf(song), z: kde.length };
}
/** Where it is in the order now; when there are more or fewer of them than before, the nearest one; -1 when it is gone. */
export function kde(queue: number[], k: Kopia | undefined, song: number): number {
	const tam = k ? miesta(queue, k.id) : [];
	if (k && tam.length === k.z && tam[k.n] !== undefined) return tam[k.n];
	return tam.reduce((best, i) => (best < 0 || Math.abs(i - song) < Math.abs(best - song) ? i : best), -1);
}

/** The slide at a place, null before a song, after it and outside the program. */
export const stepAt = (program: ProgSong[], pos: Pos): Step | null => program[pos.song]?.steps[pos.step] ?? null;

/** What comes with the next press, for "Ďalej: …": a slide, the next song, or the end. */
export function upcoming(program: ProgSong[], pos: Pos): { step: Step | null; song: ProgSong | null; end: boolean } {
	const to = nextPos(program, pos);
	if (to.song === pos.song && to.step === pos.step) return { step: null, song: null, end: true };
	const step = stepAt(program, to);
	return { step, song: to.song !== pos.song ? (program[to.song] ?? null) : null, end: !step && to.song === pos.song };
}

// ---- 1-byte move encoding (for one program version `prog`) ----
// 0..253  = absolute place in the program (flat index across songs, each having step -1..steps.length), blank = false
// 254     = hide words (blank = true), keeping the current place
// 255     = show words (blank = false), keeping the current place
export const MAX_BYTE_PLACES = 254;
export const BYTE_BLANK_ON = 254;
export const BYTE_BLANK_OFF = 255;

type StepCounts = readonly number[] | readonly { steps: readonly unknown[] }[];
const stepCountAt = (counts: StepCounts, i: number) => {
	const item = counts[i];
	return typeof item === 'number' ? item : item.steps.length;
};

/** Total number of addressable places in a program (step -1..steps.length for every song, or 1 when empty). */
export function placeCount(counts: StepCounts): number {
	if (!counts.length) return 1;
	let total = 0;
	for (let i = 0; i < counts.length; i++) total += stepCountAt(counts, i) + 2;
	return total;
}

/** Flat 1-byte index (0..253) of `pos` in a program, or null when out of range or past the 1-byte limit. */
export function encodePos(counts: StepCounts, pos: Pos): number | null {
	if (!Number.isInteger(pos.song) || !Number.isInteger(pos.step)) return null;
	if (!counts.length) return pos.song === -1 && pos.step === -1 ? 0 : null;
	if (pos.song < 0 || pos.song >= counts.length) return null;
	const n = stepCountAt(counts, pos.song);
	if (pos.step < -1 || pos.step > n) return null;
	let idx = pos.step + 1;
	for (let i = 0; i < pos.song; i++) {
		idx += stepCountAt(counts, i) + 2;
		if (idx >= MAX_BYTE_PLACES) return null;
	}
	return idx < MAX_BYTE_PLACES ? idx : null;
}

/** Decodes a flat 1-byte index (0..253) back into `{ song, step }`, or null when out of range for the program. */
export function decodePos(counts: StepCounts, idx: number): Pos | null {
	if (!Number.isInteger(idx) || idx < 0 || idx >= MAX_BYTE_PLACES) return null;
	if (!counts.length) return idx === 0 ? { song: -1, step: -1 } : null;
	let rem = idx;
	for (let song = 0; song < counts.length; song++) {
		const slots = stepCountAt(counts, song) + 2;
		if (rem < slots) return { song, step: rem - 1 };
		rem -= slots;
	}
	return null;
}

/** Encodes a slide/song move or blank toggle into a single byte (0..255), or null when JSON is needed. */
export function encodeMove(counts: StepCounts, move: { pos?: Pos; blank?: boolean }): number | null {
	if (move.pos) {
		if (move.blank !== false) return null;
		return encodePos(counts, move.pos);
	}
	if (move.blank === true) return BYTE_BLANK_ON;
	if (move.blank === false) return BYTE_BLANK_OFF;
	return null;
}

/** Decodes a single move byte (0..255) for the current program, or null when invalid. */
export function decodeByte(counts: StepCounts, byte: number): { pos?: Pos; blank: boolean } | null {
	if (!Number.isInteger(byte) || byte < 0 || byte > 255) return null;
	if (byte === BYTE_BLANK_ON) return { blank: true };
	if (byte === BYTE_BLANK_OFF) return { blank: false };
	const pos = decodePos(counts, byte);
	return pos ? { pos, blank: false } : null;
}

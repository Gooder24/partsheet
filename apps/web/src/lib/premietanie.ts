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
	/** the songbook the program was loaded from, as a title */
	from: string | null;
	queue: number[];
	pos: Pos;
	/** the words are hidden, the place in the song stays */
	blank: boolean;
	look: Look;
	/** how many screens show this plátno right now */
	outputs: number;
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

// What a musician sees while the words are on the plátno: the whole song with chords, with the lines that are being
// projected marked in it.
import { isChordLine } from '@partsheet/engine';
import { fold } from './search.ts';
import type { Step } from './slides.ts';

export type ProgAkordy = { id: number; title: string; artist: string | null; key: string | null; kapo: number; content: string };

const MARK = /^\s*(?:\d{1,2}\s*[.)]|®\s*:?|R(?:ef(?:r[eé]n)?)?\.?\s*:|B\s*[.:]|Bridge\s*[.:]?|Mostík\s*[.:]?)\s*/i;
/** A line of chords, also one that starts with the number of its stanza („1. C  G“). */
export const akordovy = (l: string) => isChordLine(l) || isChordLine(l.replace(MARK, ''));
const slova = (t: string) => fold(t.replace(/\{[^}]*\}/g, '')).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/**
 * The lines of a chord sheet that a slide shows, with the chords above them: all in the one stanza that has most of
 * the slide, so words that come back elsewhere are not marked too. A part without words (Medzihra) is the line that
 * starts with its name. Empty when the slides were written with other words than the sheet.
 */
export function riadkySlajdu(lines: string[], step: Step | null): Set<number> {
	if (!step) return new Set();
	if (!step.lines.length) {
		const i = lines.findIndex((l) => slova(l).startsWith(slova(step.label.replace(/\d+$/, ''))));
		return new Set(i < 0 ? [] : [i]);
	}
	const casti = step.lines.map(slova).filter(Boolean), cely = ` ${casti.join(' ')} `;
	let best: number[] = [], slohou: number[] = [];
	const hotova = () => {
		if (slohou.length > best.length) best = slohou;
		slohou = [];
	};
	lines.forEach((l, i) => {
		if (!l.trim()) return hotova();
		if (akordovy(l)) return;
		const t = slova(l.replace(MARK, ''));
		// a long line is cut to two on the screen, two short ones can be one
		if (t && (cely.includes(` ${t} `) || casti.some((c) => c.length > 5 && ` ${t} `.includes(` ${c} `)))) slohou.push(i);
	});
	hotova();
	return new Set(best.flatMap((i) => (i > 0 && akordovy(lines[i - 1]) ? [i - 1, i] : [i])));
}

export type Rozlozenie = { px: number; stlpce: number[][]; cele: boolean };
/** Line height and the gap between columns of the chord sheet, in ems; hudobnik/+page.svelte sets the same. */
export const RIADOK = 1.32, MEDZERA = 2;
/**
 * The parts of a song side by side, so that a wide screen has all of it at once: the largest letters (from `do_` down to
 * `od`) with which the columns fit, each a list of line numbers, a part never cut unless it is taller than the screen.
 * When even the smallest do not fit, the columns go on to the right and the page moves along them. `znak`: the width of a
 * letter in ems. Null on a screen with no room for two columns, where the song stays under itself.
 */
export function vedlaSeba(lines: string[], w: number, h: number, znak: number, od: number, do_: number): Rozlozenie | null {
	const casti: number[][] = [];
	let cast: number[] = [];
	lines.forEach((l, i) => {
		if (l.trim()) cast.push(i);
		else if (cast.length) { casti.push(cast); cast = []; }
	});
	if (cast.length) casti.push(cast);
	const siroke = (riadky: number[]) => Math.max(1, ...riadky.map((i) => [...(lines[i] ?? '').trimEnd()].length)) * znak;
	const pre = (px: number): Rozlozenie => {
		const riadkov = Math.max(1, Math.floor(h / (px * RIADOK)));
		const stlpce: number[][] = [[]];
		let plny = 0;
		for (const c of casti) for (let i = 0; i < c.length; i += riadkov) {
			const kus = c.slice(i, i + riadkov);
			if (plny && plny + 1 + kus.length > riadkov) { stlpce.push([]); plny = 0; }
			// the empty line between two parts
			if (plny) { stlpce.at(-1)!.push(-1); plny++; }
			stlpce.at(-1)!.push(...kus);
			plny += kus.length;
		}
		return { px, stlpce, cele: (stlpce.reduce((n, st) => n + siroke(st) + MEDZERA, 0) - MEDZERA) * px <= w };
	};
	for (let px = do_; px >= od; px--) {
		const r = pre(px);
		if (r.cele) return r;
	}
	return (2 * siroke(lines.map((_, i) => i)) + MEDZERA) * od <= w ? pre(od) : null;
}

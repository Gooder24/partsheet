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

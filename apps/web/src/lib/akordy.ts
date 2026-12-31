// What a musician sees while the words are on the plátno: the whole song with chords, with the lines that are being
// projected marked in it.
import { detectUseInternationalNotation, isChordLine, isMarkLine, transposeChordLine, transposeContent } from '@partsheet/engine';
import { fold } from './search.ts';
import type { Step } from './slides.ts';

export type ProgAkordy = { id: number; title: string; artist: string | null; key: string | null; kapo: number; content: string };

const MARK = /^\s*(?:\d{1,2}\s*[.)]|®\s*:?|R(?:ef(?:r[eé]n)?)?\.?\s*:|B\s*[.:]|Bridge\s*[.:]?|Mostík\s*[.:]?)\s*/i;
/** A line of chords, also one that starts with the number of its stanza („1. C  G“). */
export const akordovy = (l: string) => isChordLine(l) || isChordLine(l.replace(MARK, ''));
// „1. C  G“, „Intro: C G“, „Medzihra: C“: chords after the name of the part, which the engine takes for words
const S_NAZVOM = /^(\s*(?:\d{1,2}\s*[.)]|[\p{L}®]{1,14}\s*[:.])\s*)(\S.*)$/u;
/** A song `steps` semitones higher, with every chord moved, also the ones after the name of a part. */
export function posunAkordy(content: string, steps: number): string {
	const intl = detectUseInternationalNotation(content), lines = content.split(/\r?\n/);
	return transposeContent(content, steps).split('\n').map((l, i) => {
		const m = isChordLine(lines[i]) ? null : S_NAZVOM.exec(lines[i]);
		return m && isChordLine(m[2]) ? m[1] + transposeChordLine(m[2], steps, intl) : l;
	}).join('\n');
}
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

// 1 and 2 are the same tune, so are R, R1 and 2®, and B1b goes with B2b
const druh = (label: string) => label.replace(/\d+/g, '');
// „®:“ alone counts as a line of chords, though there is nothing to play in it
const hrane = (l: string) => akordovy(l) && !isMarkLine(l);
const maAkordy = (lines: string[], riadky: Iterable<number>) => [...riadky].some((i) => hrane(lines[i]));
const slovne = (lines: string[], riadky: Iterable<number>) => [...riadky].filter((i) => !akordovy(lines[i])).sort((a, b) => a - b);

/** The chords of one line put over another sung to the same tune: as far along the words as they were. */
function preloz(chords: string, zText: string, naText: string): string {
	const zaciatok = (t: string) => t.match(MARK)?.[0].length ?? t.length - t.trimStart().length;
	const cislo = chords.match(MARK)?.[0].length ?? 0, cisty = ' '.repeat(cislo) + chords.slice(cislo), z = zaciatok(zText), na = zaciatok(naText);
	const dlzka = Math.max(1, zText.trimEnd().length - z), nova = naText.trimEnd().length - na;
	let out = '';
	for (const m of cisty.matchAll(/\S+/g)) {
		// a number in front of the chords alone pushed the first of them off the first word
		const at = m.index === cislo && !z ? 0 : Math.max(0, m.index - z), kam = na + (at > dlzka ? nova + at - dlzka : Math.round((at / dlzka) * nova));
		out = out.padEnd(Math.max(kam, out ? out.length + 1 : 0)) + m[0];
	}
	return out;
}

/**
 * A second stanza is mostly written without chords: here it gets those of the first one, line over line, so the one who
 * plays has the chords over the words being sung. Only when both have the same number of lines; `doplnene` are the lines
 * that were added.
 */
export function doplnAkordy(lines: string[], steps: Step[]): { lines: string[]; doplnene: Set<number> } {
	const casti = [...new Set(steps.filter((s) => s.lines.length).map((s) => s.label))].map((label) => ({ label, riadky: new Set(steps.filter((s) => s.label === label).flatMap((s) => [...riadkySlajdu(lines, s)])) }));
	const nad = new Map<number, string>();
	for (const c of casti) {
		if (!c.riadky.size || maAkordy(lines, c.riadky)) continue;
		const na = slovne(lines, c.riadky);
		const vzor = casti.find((v) => druh(v.label) === druh(c.label) && maAkordy(lines, v.riadky) && slovne(lines, v.riadky).length === na.length);
		if (vzor) slovne(lines, vzor.riadky).forEach((z, k) => { if (z > 0 && hrane(lines[z - 1])) nad.set(na[k], preloz(lines[z - 1], lines[z], lines[na[k]])); });
	}
	const doplnene = new Set<number>();
	const out = lines.flatMap((l, i) => (nad.has(i) ? [nad.get(i)!, l] : [l]));
	let posun = 0;
	lines.forEach((_, i) => { if (nad.has(i)) doplnene.add(i + posun++); });
	return { lines: out, doplnene };
}

/**
 * What to light up for whoever plays: the lines being sung, or, when those have no chords, the row of chords standing
 * alone above them, else the first part of the same tune that has them (its slide in the same order, if there is one).
 */
export function hraSa(lines: string[], steps: Step[], step: Step | null): Set<number> {
	const spieva = riadkySlajdu(lines, step);
	if (!step?.lines.length || !spieva.size || maAkordy(lines, spieva)) return spieva;
	// a row of chords with nothing right under it is for all the words that follow it
	let nad = Math.min(...spieva) - 1;
	while (nad >= 0 && !hrane(lines[nad])) nad--;
	if (nad >= 0 && !lines[nad - 1]?.trim() && !lines[nad + 1]?.trim()) return new Set([nad, ...spieva]);
	const rovnake = steps.filter((s) => s.lines.length && druh(s.label) === druh(step.label)).map((s) => ({ s, r: riadkySlajdu(lines, s) })).filter((x) => maAkordy(lines, x.r));
	return (rovnake.find((x) => x.s.label === step.label) ?? rovnake.find((x) => x.s.part === step.part) ?? rovnake[0])?.r ?? spieva;
}

/** The song for whoever sings: the words alone, a number that stood in front of the chords moved to its words. */
export function lenSlova(lines: string[]): string[] {
	const out: string[] = [];
	let znacka = '';
	for (const l of lines) {
		if (hrane(l)) { znacka = l.match(MARK)?.[0].trim() || znacka; continue; }
		const words = l.replace(/\{[^}]*\}/g, '').replace(/\s+/g, ' ').trim();
		// chords with a number and no words under them
		if (znacka && !words) out.push(znacka);
		if (words) out.push(znacka && !MARK.test(words) ? `${znacka} ${words}` : words);
		else if (out.at(-1)) out.push('');
		znacka = '';
	}
	return out;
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

// The slides of a song for Premietanie, written as text someone can fix by hand:
//
//   Poradie: 1 R 2 R Medzihra B R×2
//
//   [1]
//   Aj keby nekvitol fík,
//   aj keby nerodila zem,
//
//   aj keby nebesá nedoniesli svetlo
//   v nové ráno.
//
//   [R]
//   Áno, práve vtedy pozdvihnem svoj hlas
//
//   [Medzihra] 4 takty
//
// A [label] starts a section, a blank line inside it starts its next slide, every line is one line on the screen.
// A section without words (an intro, an interlude) shows only the background; what follows its label on the same
// line is a note for whoever runs the screen. Poradie is the order the sections are sung in, repeats included;
// without it they go as written.
import { isChordLine, isMarkLine } from '@partsheet/engine';

export type Section = { label: string; note: string; slides: string[][] };
export type Parsed = { sections: Section[]; order: string[]; problems: string[] };
/** One press of Ďalej: a slide of a section, or a section without words. `part` of `of` counts within the section. */
/** `lud`: which of the lines the people say (a reading, an answer at Mass), `pocet`: which bead of how many it is,
 *  `zdroj`: where the words are from, small at the bottom right. */
export type Step = { label: string; note: string; lines: string[]; part: number; of: number; lud?: number[]; pocet?: [number, number]; zdroj?: string };

// a label has no colon, so a repeat written as [: Glória :] stays a line of words
const HEAD = /^\[([^\]\s:][^\]:]*)\]\s*(.*)$/;
const ORDER = /^poradie\s*:\s*(.*)$/i;

export function parseSlides(text: string): Parsed {
	const sections: Section[] = [];
	const problems: string[] = [];
	let order: string[] | null = null;
	let cur: Section | null = null;
	let slide: string[] = [];
	const closeSlide = () => {
		if (slide.length && cur) cur.slides.push(slide);
		slide = [];
	};
	for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
		const line = raw.replace(/\s+/g, ' ').trim();
		const head = line.match(HEAD);
		const ord = !head && line.match(ORDER);
		if (head) {
			closeSlide();
			const label = head[1].trim().replace(/\s+/g, '_');
			if (sections.some((s) => s.label === label)) problems.push(`Sekcia [${label}] je v zápise dvakrát, platí prvá.`);
			cur = { label, note: head[2].trim(), slides: [] };
			sections.push(cur);
		} else if (ord) {
			if (order) problems.push('Poradie je v zápise dvakrát, platí prvé.');
			else order = ord[1].split(/[\s,]+/).filter(Boolean);
		} else if (!line) closeSlide();
		else {
			// words before any [label] are the first verse
			if (!cur) sections.push((cur = { label: '1', note: '', slides: [] }));
			slide.push(line);
		}
	}
	closeSlide();
	// the first of two sections with one label is the one that counts
	const byLabel = new Map<string, Section>();
	for (const s of sections) if (!byLabel.has(s.label)) byLabel.set(s.label, s);
	const out: string[] = [];
	for (const token of order ?? sections.map((s) => s.label)) {
		// R×2, R*2 and Rx2 repeat a section, unless a section is really called that
		const rep = byLabel.has(token) ? null : token.match(/^(.+?)[×x*](\d)$/i);
		const label = rep ? rep[1] : token;
		if (!byLabel.has(label)) problems.push(`Poradie spomína ${token}, ale sekcia [${label}] v zápise nie je.`);
		else for (let i = 0; i < (rep ? Math.max(1, Number(rep[2])) : 1); i++) out.push(label);
	}
	if (!sections.length) problems.push('V zápise nie je žiadna sekcia.');
	return { sections: [...byLabel.values()], order: out, problems };
}

/** Every press of Ďalej for the song, in the order it is sung. */
export function stepsOf(p: Parsed): Step[] {
	const byLabel = new Map(p.sections.map((s) => [s.label, s]));
	return p.order.flatMap((label) => {
		const s = byLabel.get(label)!;
		if (!s.slides.length) return [{ label, note: s.note, lines: [], part: 1, of: 1 }];
		return s.slides.map((lines, i) => ({ label, note: s.note, lines, part: i + 1, of: s.slides.length }));
	});
}

// ---- a first draft from the song as the songbook has it ----

// a line this long is still one line on the screen; longer ones break at a comma or, failing that, between words
export const SCREEN_LINE = 38;
const SLIDE_LINES = 4;
const len = (s: string) => [...s].length;
const PLAYED = /^(intro|predohra|medzihra|dohra|predel|s[oó]lo|coda|outro)\b\s*(:?)\s*(.*)$/i;
const PLAYED_LABEL: Record<string, string> = { intro: 'Intro', predohra: 'Predohra', medzihra: 'Medzihra', dohra: 'Dohra', predel: 'Predel', solo: 'Sólo', sólo: 'Sólo', coda: 'Coda', outro: 'Outro' };
const REFRAIN = /^(?:®|R(?:ef(?:r[eé]n)?)?\.?\s*:)\s*:?\s*/i;
const REFRAIN_END = /\s*®\s*:?\s*(?:\.{2,}|…)?\s*$/;
const VERSE = /^(\d{1,2})\s*[.)]\s*/;
const BRIDGE = /^(?:B\s*[:.]|(?:Bridge|bridge|BRIDGE|Mostík|Mostik)\s*[:.]?)(?:\s+|$)/;

const MARK = /^(?:®\s*:?|R(?:ef(?:r[eé]n)?)?\.?\s*:|\d{1,2}\s*[.)]|B\s*[:.]|(?:Bridge|bridge|BRIDGE|Mostík|Mostik)\s*[:.]?)\s*/;
/** "®: C G" and "1. Am F" are a mark with the chords of the line below it: the mark alone. */
function markAlone(line: string): string {
	const m = line.match(MARK);
	return m && line.length > m[0].length && isChordLine(line.slice(m[0].length)) ? m[0].trim() : line;
}

/** "Intro: /: Em C Am G H7 :/", "medzihra", "sólo:" — played, not sung: its label and what stands after it. */
function playedOf(line: string): { label: string; note: string } | null {
	const m = line.match(PLAYED);
	// a sung line can start with the same word ("Sólo pre teba…"): a played one has a colon, nothing more, or only chords
	if (!m || !(m[2] || !m[3] || isChordLine(m[3]))) return null;
	return { label: PLAYED_LABEL[m[1].toLowerCase()] ?? m[1], note: m[3].replace(/\s+/g, ' ').trim() };
}

/** A long line as two or more screen lines, cut where the phrase ends. */
export function breakLine(line: string, max = SCREEN_LINE): string[] {
	if (len(line) <= max) return [line];
	const mid = line.length / 2;
	const cuts = (re: RegExp) => [...line.matchAll(re)].map((m) => m.index + m[0].length).filter((i) => i > 6 && line.length - i > 6);
	let at = cuts(/[,;.!?:…–]\s+/g);
	// no punctuation to break at: between words, never right after a one-letter word (a, i, k, o, s, u, v, z)
	if (!at.length) at = cuts(/\s+/g).filter((i) => !/(^|\s)\S\s+$/.test(line.slice(0, i)));
	if (!at.length) return [line];
	const cut = at.reduce((a, b) => (Math.abs(b - mid) < Math.abs(a - mid) ? b : a));
	return [...breakLine(line.slice(0, cut).trim(), max), ...breakLine(line.slice(cut).trim(), max)];
}

/** Lines as slides of at most four, as even as they come (5 lines are 3 and 2, not 4 and 1). */
function slidesFrom(lines: string[]): string[][] {
	const n = Math.ceil(lines.length / SLIDE_LINES);
	return Array.from({ length: n }, (_, i) => lines.slice(Math.round((i * lines.length) / n), Math.round(((i + 1) * lines.length) / n)));
}

/** A text that is read, not sung (a prayer), as presses of Ďalej: at most four lines on a slide, a new one for each
 *  paragraph, and a line of the text broken in two is never split between slides. */
export function textSteps(label: string, text: string): Step[] {
	const slides: string[][] = [];
	for (const paragraph of text.split(/\n{2,}/)) {
		slides.push([]);
		for (const line of paragraph.split('\n').map((l) => breakLine(l.trim()))) {
			if (slides.at(-1)!.length && slides.at(-1)!.length + line.length > SLIDE_LINES) slides.push([]);
			slides.at(-1)!.push(...line);
		}
	}
	return slides.map((lines, i) => ({ label, note: '', lines, part: i + 1, of: slides.length }));
}

/**
 * The zápis a song starts with, from its chords-over-words source: numbered verses, the refrain where ® starts
 * a stanza (or a stanza stands without a number among numbered verses) and again wherever ®: ends one or its first
 * words stand alone with dots, B: as the bridge, Intro and Medzihra lines as sections without words.
 * Good enough to project at once; whoever prepares the song fixes the breaks and the order by hand.
 */
export function draftSlides(content: string): string {
	type Draft = { label: string; note: string; lines: string[] };
	const sections: Draft[] = [];
	const order: string[] = [];
	let verse = 0;
	let refrain: Draft | null = null;
	const add = (label: string, note: string, lines: string[]) => {
		// a second [2] is [2b], a second [Medzihra] is [Medzihra2]
		let name = label;
		for (let k = 2; sections.some((s) => s.label === name); k++) name = /\d$/.test(label) ? `${label}${String.fromCharCode(96 + k)}` : `${label}${k}`;
		const made = { label: name, note, lines };
		sections.push(made);
		order.push(name);
		return made;
	};
	/** The sung lines of one stanza, up to a played part or the stanza's end. */
	const sing = (stanza: string[]) => {
		const lines = stanza.slice();
		if (!lines.length) return;
		const defines = REFRAIN.test(lines[0]);
		// "®:" closing a verse sings the refrain after it
		const again = !defines && REFRAIN_END.test(lines.at(-1)!);
		if (again) lines[lines.length - 1] = lines.at(-1)!.replace(REFRAIN_END, '');
		if (defines) {
			const words = [lines[0].replace(REFRAIN, ''), ...lines.slice(1)].map((l) => l.replace(REFRAIN_END, '')).filter(Boolean);
			const said = words.join(' ').replace(/[.…\s]+$/, '').toLowerCase();
			// "®:" alone, or with the refrain's first words as a reminder, sings the refrain again
			if (refrain && (!words.length || (said.length < 30 && refrain.lines.join(' ').toLowerCase().startsWith(said)))) order.push(refrain.label);
			else if (words.length) refrain ??= add('R', '', words);
			return;
		}
		const words = lines.filter(Boolean);
		if (words.length) {
			const numbered = words[0].match(VERSE);
			// "Na na na…" standing alone: the first words of a section sung before, sung again
			const said = words.join(' ').replace(/[.…\s]+$/, '').toLowerCase();
			const before = !numbered && /(\.{2,}|…)\s*$/.test(words.at(-1)!) && said.length < 40 ? sections.find((s) => s.lines.join(' ').toLowerCase().startsWith(said)) : undefined;
			if (before) order.push(before.label);
			else if (BRIDGE.test(words[0])) add('B', '', [words[0].replace(BRIDGE, ''), ...words.slice(1)].filter(Boolean));
			else if (numbered || !numberedSong) {
				verse = numbered ? Number(numbered[1]) : verse + 1;
				add(String(verse), '', [words[0].replace(VERSE, ''), ...words.slice(1)].filter(Boolean));
			// a stanza without a number among numbered verses is the refrain; with a refrain already there it gets the
			// next free letter, for whoever prepares the song to name
			} else if (!refrain) refrain = add('R', '', words);
			else add([...'BCDEFGHIJKLMNOP'].find((c) => !sections.some((x) => x.label === c)) ?? 'B', '', words);
		}
		if (again && refrain) order.push(refrain.label);
	};
	// chord lines go, lines of marks (®:) and played parts stay; {inline} chords go from the words
	const lines = String(content ?? '').replace(/\r\n?/g, '\n').replace(/[   ]/g, ' ').split('\n')
		.map((l) => markAlone(l.trim()))
		.filter((l) => !l || playedOf(l) || !isChordLine(l) || isMarkLine(l))
		.map((l) => (playedOf(l) ? l : l.replace(/\{[^}]*\}/g, '').replace(/\s+/g, ' ').trim()));
	// a song whose verses are numbered: some stanza starts with "1."
	const numberedSong = lines.some((l, i) => /^1\s*[.)]\s*\S/.test(l) && !lines[i - 1]);
	let stanza: string[] = [];
	for (const l of [...lines, '']) {
		const played = l ? playedOf(l) : null;
		if (l && !played) { stanza.push(l); continue; }
		sing(stanza);
		stanza = [];
		if (played) add(played.label, played.note, []);
	}
	const body = sections.map((s) => {
		const slides = slidesFrom(s.lines.flatMap((l) => breakLine(l)));
		return `[${s.label}]${s.note ? ' ' + s.note : ''}\n${slides.map((x) => x.join('\n')).join('\n\n')}`.trimEnd();
	});
	return [`Poradie: ${order.join(' ')}`, ...body].join('\n\n') + '\n';
}

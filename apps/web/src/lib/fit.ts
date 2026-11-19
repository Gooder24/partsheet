// Chords sit over their syllable by column. Shrink to a readable size, then wrap
// chord and lyric lines together so the columns stay aligned on a narrow screen.

/** Columns of the longest line; a tab counts as the 8 columns `pre` gives it. */
export const longestLine = (content: string) =>
	Math.max(0, ...content.split('\n').map((l) => [...l.replace(/\t/g, '        ').trimEnd()].length));

/** A line as columns: tabs become spaces up to the next stop of 8, as `pre` shows them. */
function columnsOf(line: string) {
	const out: string[] = [];
	for (const ch of line.trimEnd()) {
		if (ch === '\t') do out.push(' '); while (out.length % 8);
		else out.push(ch);
	}
	return out;
}

const leading = (x: string[]) => {
	let i = 0;
	while (i < x.length && x[i] === ' ') i++;
	return i;
};

/** No word or chord of `x` is split by a break before column `c`. */
const breaksCleanly = (x: string[], c: number) => c >= x.length || x[c] === ' ' || x[c - 1] === ' ';

// Legacy sheets put hymn credits and section labels on their own line. They
// introduce the following music; they are not lyrics with chords underneath.
const isHeading = (line: string) => /^(?:Hymna\b|(?:Intro|Medzihra|Predel|Capo)\s*:)/i.test(line.trim());

/**
 * Breaks lines that are longer than `width` columns, together: a chord line and its lyric line break at the same
 * column, where neither splits a word or a chord, so every chord stays over its syllable. The pieces follow each
 * other in the original order (chords, text, chords, text).
 */
function wrapTogether(lines: string[][], width: number, lyricRow = -1): string[][] {
	const out: string[][][] = lines.map(() => []);
	let rest = lines;
	while (Math.max(...rest.map((x) => x.length)) > width) {
		let cut = 0;
		for (let c = width; c > 0 && !cut; c--) if (rest.every((x) => breaksCleanly(x, c))) cut = c;
		// one word longer than the screen: cut it where the screen ends
		if (!cut) cut = width;
		rest.forEach((x, i) => out[i].push(x.slice(0, cut)));
		rest = rest.map((x) => x.slice(cut));
		// the next piece starts at the left edge; lines keep their offset against each other
		const indent = Math.min(...rest.map((x) => (x.length ? leading(x) : Infinity)));
		if (Number.isFinite(indent)) rest = rest.map((x) => x.slice(indent));
	}
	rest.forEach((x, i) => out[i].push(x));
	const pieces = Math.max(...out.map((p) => p.length));
	const lines2: string[][] = [];
	for (let k = 0; k < pieces; k++) {
		for (let i = 0; i < out.length; i++) {
			const piece = out[i][k] ?? [];
			// A chord beyond the end of the words still needs its empty lyric row,
			// otherwise it would appear over/under the following pair's chords.
			if (piece.some((ch) => ch !== ' ') || i === lyricRow) lines2.push(piece);
		}
	}
	return lines2;
}

/**
 * A chord sheet broken to `width` columns, for a screen too narrow for its longest line even at the smallest size
 * the sheet shrinks to. Each chord line breaks with the lyric line it belongs to: the one under it, or the one above
 * it when a stanza starts with text followed by chords (some songs in the old database have chords under the text).
 */
export function wrapSheet(content: string, width: number, isChord: (line: string) => boolean): string[] {
	const lines = content.split('\n');
	const out: string[] = [];
	let i = 0;
	while (i < lines.length) {
		const line = lines[i];
		const next = lines[i + 1];
		const blockStart = i === 0 || !lines[i - 1].trim();
		const chordsUnder = blockStart && line.trim() && !isChord(line) && !isHeading(line) && next?.trim() && isChord(next);
		const pairs = line.trim() && next?.trim() && (chordsUnder || (isChord(line) && !isChord(next)));
		// chords under text stay paired that way for the whole stanza
		const group = pairs ? [line, next] : [line];
		for (const piece of wrapTogether(group.map(columnsOf), width, pairs ? (chordsUnder ? 0 : 1) : -1)) out.push(piece.join('').trimEnd());
		if (!line.trim() && !pairs) {
			// wrapTogether drops blank pieces; a blank line between stanzas stays
			out.push('');
		}
		i += group.length;
		if (chordsUnder) {
			while (lines[i]?.trim() && lines[i + 1]?.trim() && !isChord(lines[i]) && isChord(lines[i + 1])) {
				for (const piece of wrapTogether([columnsOf(lines[i]), columnsOf(lines[i + 1])], width, 0)) out.push(piece.join('').trimEnd());
				i += 2;
			}
		}
	}
	return out;
}

/**
 * Font size in px that fits `columns` monospace characters into `width` px, never above `max`.
 * Below `min` it stays at `min` and the line scrolls: smaller than that is no longer readable on a music stand.
 */
export function fitSize(columns: number, width: number, charWidth: number, max: number, min = 10) {
	if (!columns || !width || !charWidth) return max;
	return Math.max(min, Math.min(max, Math.floor((width / (columns * charWidth)) * 10) / 10));
}

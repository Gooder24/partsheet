import { isChordLine } from '@partsheet/engine';

const refrain = (line = '') => line.trim().startsWith('®');

/**
 * A song longer than 8 lines goes into two columns on paper, so a page holds about twice as much, as in the old
 * songbook (songbook_manager js/song_ordering.js, splitSongIfNeeded). The split is at a blank line or a refrain,
 * as close to the middle as possible; a chord line stays with the refrain under it. A song with a line longer
 * than maxChars stays in one column, so its chords never get small enough to misread.
 */
export function columns(text: string, maxChars = Infinity): [string, string | null] {
	const lines = text.split('\n').map((l) => l.trimEnd());
	if (lines.length <= 8 || lines.some((l) => l.length > maxChars)) return [lines.join('\n'), null];
	const firstRefrain = lines.findIndex((l) => refrain(l));
	const best = (from: number, to: number) => {
		let at: number | null = null, height = Infinity;
		for (let i = Math.floor(lines.length * from); i <= Math.floor(lines.length * to); i++) {
			if (!(lines[i]?.trim() === '' || refrain(lines[i]))) continue;
			// the first refrain belongs on the left, where it is sung from
			const h = Math.max(i, lines.length - i) * (firstRefrain >= 0 && i <= firstRefrain ? 1.1 : 1);
			if (h < height) [at, height] = [i, h];
		}
		return at;
	};
	let at = best(0.5, 0.6) ?? best(0.3, 0.7);
	if (at === null) return [lines.join('\n'), null];
	if (refrain(lines[at]) && at > 0 && isChordLine(lines[at - 1])) at--;
	const trim = (ls: string[]) => ls.join('\n').replace(/^\n+|\n+$/g, '');
	const left = trim(lines.slice(0, at)), right = trim(lines.slice(at));
	return left && right ? [left, right] : [lines.join('\n'), null];
}

import { detectUseInternationalNotation, isChordLine, transposeChordToken } from '@partsheet/engine';

/** The key a song sounds in, read from its first chord and moved by `steps` semitones: "G", "Am", "F#m". */
export function keyOf(content: string, steps = 0): string | null {
	const intl = detectUseInternationalNotation(content);
	for (const line of content.split('\n')) {
		if (!isChordLine(line)) continue;
		for (const token of line.split(/[\s,]+/)) {
			const m = token.match(/^\(?([A-H](?:#|b|s(?!us))?)(m(?!aj))?/);
			// untransposed, the key stays as the song writes it (Ab, not G#)
			if (m) return (steps ? transposeChordToken(m[1], steps, intl) : m[1]) + (m[2] ? 'm' : '');
		}
	}
	return null;
}

/** -5..6: the shortest way round the twelve keys. */
export function normalSteps(steps: number) {
	const s = ((steps % 12) + 12) % 12;
	return s > 6 ? s - 12 : s;
}

/** The transposition that moves a song to `key` as keyOf writes it ("G", "Hm"; a transposed key is always in Slovak
 *  notation, where B is B flat), or null when the song has no chords or never sounds in that key. Major or minor
 *  does not matter: "G" finds a song that starts on Gm. */
export function stepsTo(content: string, key: string): number | null {
	const root = (k: string) => k.replace(/m$/, '');
	for (let steps = -5; steps <= 6; steps++) {
		const k = keyOf(content, steps);
		if (k === null) return null;
		if (root(k) === root(key)) return steps;
	}
	return null;
}

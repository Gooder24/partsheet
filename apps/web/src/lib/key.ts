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

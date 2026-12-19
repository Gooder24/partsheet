// Chords and the intermediate form every import source produces, ported from the old site's import
// (php/import/detector.php on songbook_import). A source turns a song into lines of IR; renderIr() makes the
// chords-over-lyrics text Partsheet stores.
import { rtrim, trim } from './php.ts';

export type Segment = { chord: string; text: string };
export type IrLine =
	| { type: 'lyric'; segments: Segment[] }
	| { type: 'chordonly'; chords: string[] }
	| { type: 'marker'; text: string }
	| { type: 'blank' };

// PHP's /u patterns see letters and digits of every script as word characters; JavaScript's \b only ASCII.
export const W = '[\\p{L}\\p{N}_]';
/** \b before a word: not preceded by a word character. */
export const B0 = `(?<!${W})`;
/** \b after a word: not followed by a word character. */
export const B1 = `(?!${W})`;

/**
 * Turns one chord into the songbook's form: a lowercase root is minor (c# → C#m), "mi" is "m" (Dmi → Dm),
 * A#/Bb is B, a bass after a backslash (A\C#) comes after a slash. With english, a bare B means B natural and becomes H, as tab sites from English write it.
 */
export function normalizeChord(chord: string, english = false): string {
	chord = trim(chord).replaceAll('\\', '/');
	if (chord.startsWith('(')) return '(' + normalizeChord(chord.slice(1), english);
	if (chord === '' || chord === 'N.C.' || chord.toUpperCase() === 'NC') return chord;
	const m = /^([A-Ha-h])([#b]?)(.*)$/su.exec(chord);
	if (!m) return chord;
	const [, letter, accidental, tail] = m as unknown as [string, string, string, string];
	const remap = (root: string) => (root === 'A#' || root === 'Bb' ? 'B' : root === 'B' ? (english ? 'H' : 'B') : root);
	// with the "mi" suffix, B is the natural one: Bmi is Hm even in Slovak and Czech content
	const root = letter.toUpperCase() === 'B' && accidental === '' && /^mi(?![a-z])/.test(tail) ? 'H' : remap(letter.toUpperCase() + accidental);
	let rest = tail.replace(/^mi(?![a-z])/, 'm');
	if (/^[a-z]$/.test(letter) && rest[0] !== 'm') rest = 'm' + rest;
	rest = rest.replace(/\/([A-Ha-h])([#b]?)/gu, (_, l: string, a: string) => '/' + remap(l.toUpperCase() + a));
	return root + rest;
}

// also "(G" opening a bracket, Es and As, D7/9, D5+, C#m5b and A4sus; the engine, which shows and transposes, knows the same
const CHORD = /^\(?([A-Ha-h][#b]?|[AE]s(?!us))(m|mi|maj|min|dim|aug|sus|add|M)?(\d+(\/\d{1,2})?b?)?(sus\d*)?(add\d+)?\+?([\/\\][A-Ha-h][#b]?)?[)(\d]*$/u;

/** Does the token look like a chord, or like what stands among chords (N.C., %, /: :/, 2x, dashes)? */
export function isChordToken(tok: string): boolean {
	tok = trim(tok);
	if (tok === '') return false;
	if (tok === 'N.C.' || tok === '%') return true;
	if (/^\/?:?$/.test(tok)) return true;
	if (/^\d+x$/i.test(tok) || /^x\d+$/i.test(tok)) return true;
	if (/^[-–—]+$/u.test(tok)) return true;
	// "F-G": two chords on one beat
	return tok.split('-').every((c) => CHORD.test(c));
}

/** Is every word on the line a chord? */
export function isChordLine(line: string): boolean {
	// an NBSP at the edge survives PHP's trim and splits off an empty word, which does not count
	const words = trim(line).split(/\s+/u).filter((w) => w !== '');
	return words.length > 0 && words.every(isChordToken);
}

const len = (s: string) => [...s].length;

/** One lyric line of segments → [chord line, lyric line], each chord over the start of its text. */
export function renderSegments(segments: Segment[], english = false): [string, string] {
	let chordLine = '';
	let lyricLine = '';
	let before: Segment | undefined;
	for (const seg of segments) {
		// "G (C)": the chord to choose instead stands beside the main one, which keeps its word
		const other = before !== undefined && before.chord !== '' && before.text === '' && /^\(.+\)$/.test(seg.chord ?? '');
		before = seg;
		const chord = normalizeChord(seg.chord ?? '', english);
		if (chord !== '') {
			const col = len(lyricLine);
			if (len(chordLine) < col) chordLine += ' '.repeat(col - len(chordLine));
			else if (chordLine !== '') chordLine += ' ';
			// the chord before runs past this one's place: the lyric moves right under it, but a word is never torn
			const inWord = /\p{L}$/u.test(lyricLine) && /^\p{L}/u.test(seg.text ?? '');
			if (len(chordLine) > col && !inWord && !other) lyricLine += ' '.repeat(len(chordLine) - col);
			chordLine += chord;
		}
		lyricLine += seg.text ?? '';
	}
	return [rtrim(chordLine), rtrim(lyricLine)];
}

/** A chord line over a lyric line → segments: a chord at column C takes the text from C to the next chord. */
export function twoLineToSegments(chordLine: string, lyricLine: string): Segment[] {
	const tokens: [number, string][] = [];
	let cur = '';
	let start = -1;
	[...chordLine].forEach((ch, i) => {
		if (ch === ' ' || ch === '\t' || ch === ' ') {
			if (cur !== '') tokens.push([start, cur]);
			cur = '';
			start = -1;
		} else {
			if (cur === '') start = i;
			cur += ch;
		}
	});
	if (cur !== '') tokens.push([start, cur]);
	if (!tokens.length) return [{ chord: '', text: lyricLine }];
	const lyric = [...lyricLine];
	const segs: Segment[] = [];
	if (tokens[0]![0] > 0) segs.push({ chord: '', text: lyric.slice(0, tokens[0]![0]).join('') });
	tokens.forEach(([col, chord], i) => {
		const next = i + 1 < tokens.length ? tokens[i + 1]![0] : Math.max(lyric.length, col);
		segs.push({ chord, text: col <= lyric.length ? lyric.slice(col, next).join('') : '' });
	});
	return segs;
}

/** The IR as the songbook's text. */
export function renderIr(lines: IrLine[], english = false): string {
	const out: string[] = [];
	for (const ln of lines) {
		if (ln.type === 'blank') out.push('');
		else if (ln.type === 'marker') out.push(rtrim(ln.text));
		else if (ln.type === 'chordonly') out.push(rtrim(ln.chords.map((c) => normalizeChord(c, english)).filter((c) => c !== '').join('  ')));
		else {
			const [c, l] = renderSegments(ln.segments, english);
			if (trim(c) === '') out.push(l);
			else out.push(c, l);
		}
	}
	return normalizeOutput(out.join('\n'));
}

/** No trailing spaces, at most one blank line in a row, none at the start or end. */
export function normalizeOutput(text: string): string {
	const out: string[] = [];
	let blank = 0;
	for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
		const l = rtrim(raw);
		if (l === '') {
			if (++blank > 1) continue;
		} else blank = 0;
		out.push(l);
	}
	while (out.length && out[0] === '') out.shift();
	while (out.length && out.at(-1) === '') out.pop();
	return out.join('\n');
}

const CZ_WORDS = new RegExp(`${B0}(jsem|jsi|jsme|mezi|jako|ktery|proto|vsak|jeste|divka)${B1}`, 'u');
const SK_WORDS = new RegExp(`${B0}(som|sme|ako|ktory|preto|vsetko|ved|este|aby|ked|dievca)${B1}`, 'u');

/** 'sk' | 'cz' | 'en' | 'other', from the words of a song. */
export function detectLanguage(text: string): 'sk' | 'cz' | 'en' | 'other' {
	const t = text.toLowerCase();
	if (/[ľĺŕôä#]/u.test(t) && /[ľĺŕô]/u.test(t)) return 'sk';
	if (/[řěů]/u.test(t)) return 'cz';
	if (/[áčďéíňóšťúýž]/u.test(t)) {
		if (/[ôä]/u.test(t)) return 'sk';
		if (CZ_WORDS.test(t)) return 'cz';
		if (SK_WORDS.test(t)) return 'sk';
		return 'cz';
	}
	if (CZ_WORDS.test(t)) return 'cz';
	if (SK_WORDS.test(t)) return 'sk';
	const ascii = (t.match(/[a-z]/g) ?? []).length;
	const all = Math.max(1, (t.match(/\p{L}/gu) ?? []).length);
	return ascii / all > 0.95 ? 'en' : 'other';
}

/** 'easy' = open chords only, 'barreMinor' (Hm, F#m…), 'barreMajor' (F, B, H…). */
function classifyChord(chord: string): 'easy' | 'barreMinor' | 'barreMajor' {
	const m = /^([A-Ha-h])([#b]?)/.exec(chord);
	if (!m) return 'easy';
	const root = m[1]!.toUpperCase() + m[2];
	const minor = /^m(?!aj)/.test(chord.slice(m[0].length));
	if (minor) return ['A', 'E', 'D'].includes(root) ? 'easy' : 'barreMinor';
	return ['C', 'D', 'E', 'G', 'A'].includes(root) ? 'easy' : 'barreMajor';
}

/** How hard the song is to play, from its chords: barre chords make it normal, many of them hard. */
export function detectDifficulty(content: string): 'easy' | 'normal' | 'hard' {
	const chords = new Set<string>();
	for (const line of content.split('\n')) {
		if (!isChordLine(line)) continue;
		for (const tok of trim(line).split(/\s+/u)) if (/^[A-Ha-h][#b]?/.test(tok)) chords.add(tok);
	}
	if (!chords.size) return 'normal';
	let major = 0;
	let minor = 0;
	for (const c of chords) {
		const k = classifyChord(c);
		if (k === 'barreMajor') major++;
		else if (k === 'barreMinor') minor++;
	}
	if (major >= 2 || major + minor >= 4) return 'hard';
	if (major + minor >= 1 || chords.size >= 7) return 'normal';
	return 'easy';
}

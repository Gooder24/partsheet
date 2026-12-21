// Songs from text: a paste or an uploaded file with chords over the lyrics or inline [C], one song or many
// (php/import/scrapers.php, parsers.php and meta.php on the old site).
import { B0, B1, isChordLine, isChordToken, type IrLine, type Segment, twoLineToSegments } from './chords.ts';
import { isJunkLine, isPureMarker, lineStartsSection } from './format.ts';
import { decodeEntities } from './html.ts';
import { rtrim, trim } from './php.ts';

/** Text where every chord stands between two \x01 → IR. Used by sources with inline chords. */
export function markedToIr(marked: string): IrLine[] {
	marked = decodeEntities(marked).replaceAll(' ', ' ').replaceAll('\t', '');
	const ir: IrLine[] = [];
	for (const line of marked.split('\n')) {
		const parts = line.split('\x01');
		const segments: Segment[] = [];
		const chords: string[] = [];
		const leading = parts.shift();
		if (leading) segments.push({ chord: '', text: leading });
		for (let i = 0; i < parts.length; i += 2) {
			const chord = parts[i] ?? '';
			segments.push({ chord, text: parts[i + 1] ?? '' });
			if (trim(chord) !== '') chords.push(chord);
		}
		const lyric = segments.map((s) => s.text).join('');
		if (trim(lyric) === '' && !chords.length) ir.push({ type: 'blank' });
		else if (/^[\s,._\-|]*$/u.test(lyric) && chords.length) ir.push({ type: 'chordonly', chords });
		else ir.push({ type: 'lyric', segments });
	}
	return ir;
}

/** "[Em] [A] (4x)", "/: [G] [C] :/" or "Predohra: [G] [C]": chords without words, with a name or a repeat, as a chord line
 *  ("Em A 4x"); null for a line with words. */
function chordsAlone(line: string): string | null {
	const rest = line.replace(/\[([^\]]{1,10})\]/gu, (m, c: string) => (isChordToken(trim(c)) ? '\x01' : m));
	const m = /^\s*(\p{L}+\s*:)?((?:[\s\x01|/]|:\/|\/:|\(?\d+\s*[x×]\)?)*)$/u.exec(rest);
	if (!m || !m[2]!.includes('\x01')) return null;
	const times = /(\d+)\s*[x×]/u.exec(m[2]!)?.[1] ?? (m[2]!.includes('/:') ? '2' : '');
	// a "/" between two groups of chords stays, "/:" and ":/" are the repeat above
	const chords = [...line.matchAll(/\[([^\]]{1,10})\]|(?<=\s)\/(?=\s)/gu)].map((c) => trim(c[1] ?? c[0]));
	return [m[1]?.replace(/\s+:/u, ':'), ...chords, times && `${times}x`].filter(Boolean).join(' ');
}

/** Plain text with chords over the lyrics, or with inline [C] chords → IR. */
export function plaintextToIr(text: string): IrLine[] {
	// "([D7])" is the chord (D7), its brackets are not words; "[G (C)]" is G with C to choose instead, two chords
	text = text
		.replace(/\r\n?/g, '\n')
		.replaceAll('\t', '    ')
		.replace(/\(\[([^\]\n]{1,8})\]\)/gu, (m, c: string) => (isChordToken(trim(c)) ? `[(${trim(c)})]` : m))
		.replace(/\[([^\]()\n]{1,8})\(([^\]()\n]{1,8})\)\]/gu, (m, a: string, b: string) => (!isChordToken(a + `(${b})`) && isChordToken(trim(a)) && isChordToken(trim(b)) ? `[${trim(a)}][(${trim(b)})]` : m));
	// inline [chord]? [Chorus] and [Bridge] are marks, not chords starting with C or B
	const inline = [...text.matchAll(/\[([^\]\r\n]{1,10})\]/gu)].some((m) => isChordToken(trim(m[1]!)));
	const lines = text.split('\n');
	const ir: IrLine[] = [];
	if (inline) {
		for (const line of lines) {
			const alone = chordsAlone(line);
			if (trim(line) === '') ir.push({ type: 'blank' });
			else if (alone) ir.push(isChordLine(alone) ? { type: 'chordonly', chords: alone.split(' ') } : { type: 'lyric', segments: [{ chord: '', text: alone }] });
			else if (isPureMarker(line)) ir.push({ type: 'marker', text: rtrim(line) });
			else ir.push(...markedToIr(line.replace(/\[([^\]]{1,10})\]/gu, (m, c: string) => (isChordToken(trim(c)) ? `\x01${c}\x01` : m))));
		}
		return ir;
	}
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i]!;
		if (trim(line) === '') ir.push({ type: 'blank' });
		else if (isChordLine(line)) {
			const next = lines[i + 1] ?? '';
			// only a mark alone ("R:", "1.") parts a chord line from its lyric; "R: text" is a lyric line
			if (trim(next) !== '' && !isChordLine(next) && !isPureMarker(next)) {
				ir.push({ type: 'lyric', segments: twoLineToSegments(line, next) });
				i++;
			} else ir.push({ type: 'chordonly', chords: trim(line).split(/\s+/u) });
		} else if (isPureMarker(line)) ir.push({ type: 'marker', text: rtrim(line) });
		else ir.push({ type: 'lyric', segments: [{ chord: '', text: rtrim(line) }] });
	}
	return ir;
}

/** "Song – Artist" → [title, artist]; artistFirst reads "Artist – Song". */
export function splitTitleArtist(s: string, artistFirst = false): [string, string] {
	s = trim(s);
	for (const sep of ['–', '—', ' - ', ' : ', ':']) {
		const pos = s.indexOf(sep);
		if (pos !== -1) {
			const a = trim(s.slice(0, pos));
			const b = trim(s.slice(pos + sep.length));
			return artistFirst ? [b, a] : [a, b];
		}
	}
	return [s, ''];
}

/** The title without a source's note in brackets (about chords, a version, capo), but with a real subtitle. */
export function cleanTitle(title: string): string {
	const t = title.replace(/\s*\((?:[^)]*(?:akord|spr[aá]vn|verzi|oprav|capo|tab|naozaj|correct|chords?)[^)]*)\)\s*$/iu, '');
	return trim(t) !== '' ? trim(t) : trim(title);
}

/** Words without diacritics, two letters or more, each once: to compare titles. */
export function tokens(s: string): string[] {
	const ascii = s.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^\x00-\x7f]/g, '');
	return [...new Set(ascii.replace(/[^a-z0-9]+/g, ' ').split(' ').filter((t) => t.length >= 2))];
}

/** Normalized title preserving digits and single-letter initials ("Rock and roll 2", "S.O.S."). */
export function titleKey(s: string): string {
	return s.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, ' ').trim();
}

const CAPO_MAX = 12;
const CAPO_CORE = '(?:capo|kapod[aá]ster)\\s+(?:na\\s+)?([ivxlcdm]+|\\d+)\\.?\\s*(?:pra[žz](?:ec|ci|cu))?\\.?';
const ROMAN: Record<string, number> = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10, xi: 11, xii: 12 };
const romanOrInt = (s: string) => (/^\d+$/.test(s) ? Number(s) : (ROMAN[s.toLowerCase()] ?? 0));

export type SongMeta = { capo: number; capoAlt: string; difficulty: '' | 'easy' | 'normal' | 'hard' };

/** Takes capo, key, tempo and difficulty lines out of a song: [what they said, the song without them]. */
export function stripSongMeta(body: string): [SongMeta, string] {
	const meta: SongMeta = { capo: 0, capoAlt: '', difficulty: '' };
	const out: string[] = [];
	for (const line of body.split('\n')) {
		let t = trim(line);
		if (t === '') {
			out.push(line);
			continue;
		}
		// capo as the whole line: "Capo 2", "capo II.", "Capo 2 (original 0)"
		const m = new RegExp(`^${CAPO_CORE}(.*)$`, 'iu').exec(t);
		if (m) {
			const val = romanOrInt(m[1]!);
			if (val >= 1 && val <= CAPO_MAX) {
				meta.capo = val;
				const alt = /original\s+([^\s)]+)/iu.exec(m[2]!);
				if (alt) meta.capoAlt = trim(alt[1]!);
				continue;
			}
		}
		// capo set right of a chord line: "Cmj7          Kapodaster III."
		const m2 = new RegExp(`^(.*?)\\s{2,}${CAPO_CORE}\\s*$`, 'iu').exec(line);
		if (m2) {
			const val = romanOrInt(m2[2]!);
			if (val >= 1 && val <= CAPO_MAX) {
				meta.capo = val;
				const rest = rtrim(m2[1]!);
				if (rest !== '') out.push(rest);
				continue;
			}
		}
		const d = /^(easy|normal|hard)\s*,?\s*$/iu.exec(t);
		if (d) {
			meta.difficulty = d[1]!.toLowerCase() as SongMeta['difficulty'];
			continue;
		}
		// the original key noted right of the chords
		const o = /^(.*?)\s{2,}orig(in[aá]l)?\.?\s*(?:od\s+\S+)?\s*$/iu.exec(line);
		if (o) {
			const rest = rtrim(o[1]!);
			if (rest !== '') out.push(rest);
			continue;
		}
		if (/^orig(in[aá]l)?\.?\s*(od\s+\S+)?\s*$/iu.test(t)) continue;
		if (/^(t[oó]nina|ladenie|key|tuning)\s*:/iu.test(t)) continue;
		// "iná verzia: E C#m F#7" keeps the chords, drops the note
		const v = /^(in[aá]|alternat[ií]vn[aá])\s+verzi[ae]\s*:\s*(.*)$/iu.exec(t);
		if (v) {
			t = trim(v[2]!);
			if (t !== '') out.push(t);
			continue;
		}
		out.push(line);
	}
	return [meta, out.join('\n')];
}

/** Does the title look like a broken piece of the source rather than a song's name? */
export function titleLooksTruncated(title: string): boolean {
	const t = trim(title);
	const n = [...t].length;
	if (/^(\/:|:\/|®|R:)/u.test(t)) return true;
	if (n > 40 && t.includes(',')) return true;
	if (new RegExp(`${B0}(ladenie|tuning|capo)${B1}`, 'iu').test(t)) return true;
	if (n > 65) return true;
	// a fret diagram ("x02212", "320030") stuck before the real title
	if (new RegExp(`${B0}x?[0-9]{5,6}`, 'u').test(t)) return true;
	if (/\([x0-9-]{4,}\)/u.test(t)) return true;
	// two sentences stuck together on a long title
	if (n > 25 && /\.\s+\p{Lu}/u.test(t)) return true;
	const toks = t.split(/[\s+]+/u).filter((x) => x !== '');
	if (toks.length >= 2) {
		const chords = toks.filter(isChordToken).length;
		if (chords >= 3 && chords / toks.length >= 0.5) return true;
	}
	return false;
}

/**
 * Splits a paste into songs. Boundaries: a line of --- or ===, a "# Title" line, two junk lines in a row,
 * three blank lines.
 */
export function splitSongs(raw: string): string[] {
	// a model's answer may come in a code fence: its ``` lines are no part of any song
	raw = raw.replace(/\r\n?/g, '\n').split('\n').filter((l) => !/^\s*```/.test(l)).join('\n');
	const hasChord = (p: string) => p.split('\n').map(trim).some((l) => l !== '' && isChordLine(l));
	const enough = (p: string) => hasChord(p) || p.split('\n').map(trim).filter((l) => l !== '').length >= 2;
	let parts: string[];
	// a "# Title" line starts a song also where the others are parted by ---
	if (/^\s*[-=*_]{3,}\s*$/m.test(raw)) parts = raw.split(/^\s*[-=*_]{3,}\s*$/m).flatMap((p) => trim(p).split(/\n(?=[ \t]*#\s+\S)/));
	else {
		const segs: string[] = [];
		let cur: string[] = [];
		let pendingTitle = '';
		let junkRun = 0;
		const flush = () => {
			const body = trim(cur.join('\n'));
			cur = [];
			// a piece with no chord line and under two lines is leftover junk; a pending title waits for the next song
			if (body === '' || !enough(body)) return;
			segs.push((pendingTitle !== '' ? `# ${pendingTitle}\n` : '') + body);
			pendingTitle = '';
		};
		for (const line of raw.split('\n')) {
			// a capo line is junk for the formatter, but here it still belongs to the song (takeMeta reads it later)
			if (isJunkLine(line) && !/^\s*capo\s+\d+\s*$/i.test(line)) {
				if (++junkRun === 2) flush();
				continue;
			}
			junkRun = 0;
			const h = /^\s*#\s+(\S.*)$/.exec(line);
			if (h) {
				flush();
				pendingTitle = trim(h[1]!);
				continue;
			}
			cur.push(line);
		}
		flush();
		parts = segs.flatMap((p) => p.split(/\n[ \t]*\n[ \t]*\n[ \t]*\n+/));
	}
	return parts.map(trim).filter((p) => p !== '' && enough(p));
}

/** A line about the music (capo, key, tempo), not a title or an artist. */
export function isMetaLine(line: string): boolean {
	const t = trim(line);
	if (t === '') return false;
	if (new RegExp(`^(capo|kapo)${B1}`, 'iu').test(t) || new RegExp(`${B0}capo\\s+([ivxlcdm]+|\\d+)${B1}`, 'iu').test(t)) return true;
	return new RegExp(`^(t[oó]nina|key|ladenie|tuning|tempo|rytmus|rhythm|bpm|orig(in[aá]l)?|kapod[aá]ster)${B1}`, 'iu').test(t);
}

/** A line that must not be taken for the artist: capo, a section, chords with commas, a tag, a category. */
function badArtistLine(line: string, knownTags: string[]): boolean {
	const t = trim(line);
	if (t === '' || isMetaLine(t) || lineStartsSection(t)) return true;
	if (isChordLine(trim(t.replace(/[,\-–—]+/gu, ' ')))) return true;
	if (knownTags.includes(t.toLowerCase())) return true;
	// a labelled line ("Autor: …", "Hudba a text: …", "Rytmus: …") says who wrote it or how it goes, not who sings it
	if (/^[\p{L} ]{2,25}:/u.test(t)) return true;
	return /^(ľudov|ludov|folk|tradi|duchovn|vianočn|adventn)/iu.test(t);
}

/** Title and artist from the head of one song; the rest is its body. A song is never dropped for no title. */
export function extractUploadMeta(chunk: string, knownTags: string[] = []): { title: string; artist: string; body: string } {
	const lines = chunk.split('\n');
	let title = '';
	let artist = '';
	let i = 0;
	while (i < lines.length && trim(lines[i]!) === '') i++;
	while (i < lines.length && isMetaLine(lines[i]!)) i++;
	while (i < lines.length && trim(lines[i]!) === '') i++;
	const firstLine = i < lines.length ? trim(lines[i]!) : '';
	const isSection = /^(\[|\d+\.|R:|®|Ref|Verse|Chorus|Bridge|Intro)/iu.test(firstLine) || isPureMarker(firstLine);
	if (firstLine !== '' && !isChordLine(lines[i]!) && !isSection) {
		const first = firstLine.replace(/^#\s+/, '');
		if (first.includes(' - ')) [title, artist] = splitTitleArtist(first);
		else title = first;
		i++;
		if (artist === '' && i < lines.length) {
			const second = trim(lines[i]!);
			const [, probe] = stripSongMeta(second);
			if (second !== '' && [...second].length < 40 && !badArtistLine(second, knownTags) && !badArtistLine(probe, knownTags)
				&& !/^(\d+\.|R:|®|\[)/u.test(second) && !isPureMarker(second)) {
				artist = second;
				i++;
			}
		}
	}
	const body = trim(lines.slice(i).join('\n'));
	if (title === '') {
		for (const l of body.split('\n')) {
			const t = trim(l);
			if (t === '' || isChordLine(l) || isPureMarker(t) || isMetaLine(t)) continue;
			title = t.replace(/^\s*(\d+\.|R:|®:?)\s*/u, '');
			break;
		}
	}
	return { title: trim(title), artist: trim(artist), body };
}

export type Fields = { tags: string[]; artist: string; youtube: string; abc: string; category: string; source: string };

/**
 * Takes out of one song the lines the import reads as fields: "Tagy: a, b", "Interpret: …", "Kategória: …",
 * "Zdroj: …", "YouTube: <link>" and notes in ABC, from a line "X:" (or "Noty:" above it) to the first blank line.
 */
export function takeFields(chunk: string): [Fields, string] {
	const f: Fields = { tags: [], artist: '', youtube: '', abc: '', category: '', source: '' };
	const out: string[] = [];
	const lines = chunk.split('\n');
	for (let i = 0; i < lines.length; i++) {
		const t = trim(lines[i]!);
		let m: RegExpExecArray | null;
		if ((m = /^(?:tagy|tags|štítky)\s*:\s*(.*)$/iu.exec(t))) f.tags.push(...m[1]!.split(/[,;]/).map(trim).filter((x) => x !== ''));
		else if ((m = /^interpret\s*:\s*(.+)$/iu.exec(t))) f.artist ||= trim(m[1]!);
		else if ((m = /^(?:kateg[oó]ria|category)\s*:\s*(.+)$/iu.exec(t))) f.category ||= trim(m[1]!);
		else if ((m = /^(?:zdroj|source)\s*:\s*(.+)$/iu.exec(t))) f.source ||= trim(m[1]!);
		else if ((m = /^(?:youtube|video)\s*:\s*(\S+)$/iu.exec(t))) f.youtube ||= m[1]!;
		else if (/^X:\s*\d*$/.test(t) || (/^(?:noty|notes)\s*:?$/iu.test(t) && /^X:/.test(trim(lines[i + 1] ?? '')))) {
			if (!t.startsWith('X:')) i++;
			const tune: string[] = [];
			for (; i < lines.length && trim(lines[i]!) !== ''; i++) tune.push(trim(lines[i]!));
			f.abc ||= tune.join('\n');
		} else out.push(lines[i]!);
	}
	return [f, out.join('\n')];
}

/** A strict candidate for the title of a second song inside one piece of a paste. */
function looksLikeEmbeddedTitle(line: string): boolean {
	const t = trim(line);
	const n = [...t].length;
	if (n < 5 || n > 45 || /[.,;!?:]$/u.test(t) || isChordLine(t)) return false;
	if (new RegExp(`^(intro|outro|bridge|solo|coda|verse|chorus|riff|interlude|middle|song|end|medzihra|predohra|dohra|refr[eé]n|slohy?|sloka|instrumental)${B1}`, 'iu').test(t)) return false;
	const toks = t.split(/\s+/u).filter((x) => x !== '');
	if (!toks.length || toks.length > 5) return false;
	let caps = 0;
	let words = 0;
	for (const tok of toks) {
		const f = [...tok][0]!;
		if (f.toLowerCase() === f.toUpperCase()) continue;
		words++;
		if (f.toUpperCase() === f) caps++;
	}
	return words > 0 && caps / words >= 0.8;
}

/** Cuts a piece where a Title Case line inside it is the title of a song the songbook already has. */
export function splitKnownTitles(chunks: string[], knownTitles: Iterable<string>): string[] {
	const known = new Set<string>();
	for (const t of knownTitles) {
		const key = tokens(t).join(' ');
		if (key !== '') known.add(key);
	}
	const out: string[] = [];
	for (const chunk of chunks) {
		const lines = chunk.replace(/\r\n?/g, '\n').split('\n');
		const total = lines.length;
		const first = trim(lines.find((l) => trim(l) !== '') ?? '').replace(/^#\s+/, '');
		const firstKey = tokens(first).join(' ');
		const cuts: number[] = [];
		for (let i = Math.max(6, Math.floor(total * 0.25)); i < total - 3; i++) {
			if (trim(lines[i - 1] ?? '') !== '' || !looksLikeEmbeddedTitle(lines[i]!)) continue;
			const key = tokens(trim(lines[i]!)).join(' ');
			if (key !== '' && key !== firstKey && known.has(key)) cuts.push(i);
		}
		if (!cuts.length) {
			out.push(trim(chunk));
			continue;
		}
		const bounds = [0, ...cuts, total];
		for (let p = 0; p < bounds.length - 1; p++) {
			const from = bounds[p]!;
			const to = bounds[p + 1]!;
			const piece = p === 0 ? trim(lines.slice(from, to).join('\n')) : `# ${trim(lines[from]!)}\n` + trim(lines.slice(from + 1, to).join('\n'));
			if (trim(piece) !== '') out.push(piece);
		}
	}
	return out;
}

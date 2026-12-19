// The songbook's own style, applied to the output of every import source (php/import/formatter.php on the old
// site, with Karchi's marks of December 2026): verses numbered only when they repeat, the chorus "®: " at the start
// of its first line and later just "®" on the line right under the stanza, a repeated verse alike ("1. " and "1."),
// other marks on a line of their own, a repeated verse or chorus written once, long melismas cut to three letters,
// intro chords without commas.
import { B0, B1, isChordLine, isChordToken, normalizeOutput } from './chords.ts';
import { ltrim, rtrim, strlen, trim } from './php.ts';

const JUNK_WORDS =
	/ATTENTION:|Worked out on request|If you like my|don't hesitate|Here is the list|Do you mind your avatar|STARS it deserves|add favorite|per-?page=\d+/iu;
const COUNT_IN = /^(one|two|three|four|jeden|dva|tri|štyri)[\s,!]+((one|two|three|four|jeden|dva|tri|štyri)[\s,!]+){2,}/iu;

/** A line an uploader left in (URL, ATTENTION, asking for stars, a count-in). */
export function isJunkLine(line: string): boolean {
	const t = trim(line);
	if (t === '') return false;
	if (/^https?:\/\//i.test(t)) return true;
	if (/^capo\s+\d+$/i.test(t)) return true;
	if (/^\(orig(inal)?\.?\s+in\s+[A-H][#b]?m?\)$/i.test(t)) return true;
	if (/\(youtube starts/i.test(t)) return true;
	return JUNK_WORDS.test(t) || COUNT_IN.test(t);
}

/** "| 1 2 3 4 |" → null (dropped); "| CM7 | GM7 |" → "CM7  GM7"; any other line as it is. */
function gridToChords(line: string): string | null {
	const t = trim(line);
	if (t === '' || !t.includes('|')) return line;
	if (t.split('|').length - 1 < 2) return line;
	const inner = t.replace(/^[| ]+|[| ]+$/g, '');
	if (/^[\d\s|]+$/.test(inner)) return null;
	const chords: string[] = [];
	for (const raw of inner.split('|').map(trim)) {
		if (raw === '') continue;
		const tok = raw.replace(/\*+$/, '');
		if (!isChordToken(tok)) return line;
		if (chords.at(-1) !== tok) chords.push(tok);
	}
	return chords.length ? chords.join('  ') : null;
}

function stripJunk(lines: string[]): string[] {
	const out: string[] = [];
	for (const line of lines) {
		if (isJunkLine(line)) continue;
		// a fingering ("Cdim" and "= xx2323" under it) is no part of the song
		if (/^\s*=\s*[x\d]{6}\s*$/i.test(line)) {
			if (out.length && isChordLine(out.at(-1)!)) out.pop();
			continue;
		}
		const g = gridToChords(line);
		if (g === null) continue;
		// a reference mark belongs on a line of its own, even when a hand fix left it after the text
		const m = /^(.*\S)\s+(®|R\.)$/u.exec(g);
		if (!isChordLine(g) && m) out.push(m[1]!, m[2]!);
		else out.push(g);
	}
	return out;
}

// every mark ends with : . ) or ], so it may stand without a space after it
const MARKER = '(®:?|\\(r\\)|R[.:]|Ref\\.?:|\\d+\\.|B[.:]|\\[[^\\]?]+\\]|(?:intro|chorus|verse|sloka|refr[eé]n|bridge|solo|outro|medzihra|mezihra|predohra|dohra)\\s*:)';
const STARTS_MARKER = new RegExp(`^\\s*${MARKER}`, 'iu');
const WHOLE_MARKER = new RegExp(`^${MARKER}$`, 'iu');
const INLINE_MARKER = new RegExp(`^(\\s*)${MARKER}(\\s*)`, 'iu');
const SECTION_WORD =
	/^(Medzihra|Mezihra|Intro|Predohra|Dohra|Solo|Coda|Outro|Bridge|Break|Chorus|Pre[- ]?Chorus|End[- ]?Chorus|Instrumental|Interlude|Refr[eé]n|Ref\.?|Verse(\s*\d+)?|Sloka(\s*\d+)?)$/iu;

/** Is the line a section mark and nothing else ("R:", "2.", "[Chorus]", "Medzihra")? */
export function isPureMarker(line: string): boolean {
	const t = trim(line);
	if (t === '') return false;
	return SECTION_WORD.test(t) || WHOLE_MARKER.test(t);
}

/** Does a section start on this line? */
export function lineStartsSection(line: string): boolean {
	if (isChordLine(line)) return false;
	if (isPureMarker(trim(line))) return true;
	return STARTS_MARKER.test(line);
}

/** A blank line before every mark that starts a section in the middle of a block. */
function presplit(lines: string[]): string[] {
	const res: string[] = [];
	for (const line of lines) {
		if (trim(line) !== '' && lineStartsSection(line)) {
			// a mark inline on a lyric line takes the chord line over it along; a mark alone does not take the intro
			const inline = !isPureMarker(trim(line));
			if (inline && res.length && isChordLine(res.at(-1)!)) {
				const chord = res.pop()!;
				if (res.length && trim(res.at(-1)!) !== '') res.push('');
				res.push(chord);
			} else if (res.length && trim(res.at(-1)!) !== '') res.push('');
		}
		res.push(line);
	}
	return res;
}

type Section = 'none' | 'verse' | 'chorus' | 'bridge' | 'interlude' | 'instrumental' | 'strip' | 'other';

/** What kind of section a mark opens. Break is not a bridge; Pre-Chorus is no chorus. */
function sectionType(marker: string): Section {
	const m = trim(marker).replace(/^[\[\]: \t]+|[\[\]: \t]+$/g, '');
	if (m === '') return 'none';
	if (/^\d+\.?$/.test(m)) return 'verse';
	if (/^(verse|sloka)\s*\d*$/iu.test(m)) return 'verse';
	if (/^(pre|end)[- ]?(chorus|refr)/iu.test(m)) return 'strip';
	if (/(®|\(r\)|^r\.?$|^ref\.?$|refr|chorus)/iu.test(m)) return 'chorus';
	if (new RegExp(`^break${B1}`, 'iu').test(m)) return 'strip';
	if (/^(b\.?|bridge|most)$/iu.test(m)) return 'bridge';
	if (/(medzihra|mezihra|interlude)/iu.test(m)) return 'interlude';
	if (/(solo|predohra|dohra|outro|coda|instrumental|intro|úvod|link)/iu.test(m)) return 'instrumental';
	return 'other';
}

const chars = (s: string) => [...s];

/** The block's mark (a line of its own, or a prefix of its first lyric line) and its lines without it. */
function extractBlockMarker(block: string[]): [string, string[]] {
	if (!block.length) return ['', block];
	const first = trim(block[0]!);
	if (isPureMarker(first)) return [first, block.slice(1)];
	block = [...block];
	for (let idx = 0; idx < block.length; idx++) {
		const line = block[idx]!;
		if (isChordLine(line)) continue;
		const mm = INLINE_MARKER.exec(line);
		if (mm) {
			const marker = trim(mm[2]!);
			const prefix = chars(mm[0]).length;
			const rest = chars(line).slice(prefix).join('');
			if (idx > 0 && isChordLine(block[idx - 1]!)) {
				// the mark leaves the lyric line, and the chord line over it moves left as far
				block[idx] = rest;
				block[idx - 1] = block[idx - 1]!.replace(new RegExp(`^ {0,${prefix}}`), '');
			} else block[idx] = ltrim(rest);
			return [marker, block];
		}
		break;
	}
	return ['', block];
}

/** Chords alone on a line (intro, interlude): no commas or dashes, the same chord twice in a row once. */
function declutterChordLine(line: string): string {
	const out: string[] = [];
	for (const tok of trim(line.replaceAll(',', ' ')).split(/\s+/u).filter((t) => t !== '')) {
		if (tok === '-' || tok === '–' || tok === '—') continue;
		if (out.at(-1) === tok) continue;
		out.push(tok);
	}
	return out.join('  ');
}

const FOLD: Record<string, string> = {
	á: 'a', ä: 'a', č: 'c', ď: 'd', é: 'e', ě: 'e', í: 'i', ľ: 'l', ĺ: 'l', ň: 'n', ó: 'o', ô: 'o', ŕ: 'r', ř: 'r',
	š: 's', ť: 't', ú: 'u', ů: 'u', ý: 'y', ž: 'z'
};
const fold = (s: string) => s.replace(/[áäčďéěíľĺňóôŕřšťúůýž]/gu, (c) => FOLD[c]!);

/** The bare words of a verse, to find verses that repeat. */
function verseSignature(lines: string[], foldDiacritics = false): string {
	const parts = lines.filter((l) => trim(l) !== '' && !isChordLine(l));
	let s = parts.join(' ').toLowerCase();
	if (foldDiacritics) s = fold(s);
	return s.replace(/[^\p{L}\p{N}]+/gu, '');
}

const REPEAT_SIGNS = new RegExp(`\\/:|:\\/|${B0}\\d+x${B1}`, 'gu');

function blockWords(lines: string[]): string[] {
	const text = lines.filter((l) => trim(l) !== '' && !isChordLine(l)).map((l) => l.replace(REPEAT_SIGNS, ' '));
	return fold(text.join(' ').toLowerCase()).split(/[^\p{L}\p{N}]+/u).filter((w) => w !== '');
}

/** The chords of a block: each once, or (exact) all of them in their order. */
function blockChords(lines: string[], exact: boolean): string[] {
	const out: string[] = [];
	for (const l of lines) {
		if (!isChordLine(l)) continue;
		for (const t of trim(l).split(/\s+/u)) if ((exact ? /^\(?[A-H]/u : /^[A-H]/u).test(t) && (exact || !out.includes(t))) out.push(t);
	}
	return out;
}

type Words = [string[], string[], number];

/**
 * Does block a repeat the earlier block b? A repeat may change a word, add /: :/ or a repeated line, or be part of
 * the chorus, but not end differently, change key or be a single reminding line: those a person writes on purpose.
 * exact: the text is copied word by word (a photo of a songbook, a recording), so a changed word or other
 * chords are another text.
 */
function blockRepeats([wa, ca, na]: Words, [wb, cb]: Words, exact: boolean): boolean {
	if (ca.length && cb.length && ca.some((c) => !cb.includes(c))) return false;
	if (exact && ca.length && ca.join(' ') !== cb.join(' ')) return false;
	if (wa.length === wb.length && wa.every((w, i) => w === wb[i])) return true;
	if (wa.length < 4 || wb.length < 4) return false;
	const pairs = (w: string[]) => [...new Set(w.slice(0, -1).map((x, i) => x + ' ' + w[i + 1]))];
	const pa = pairs(wa);
	const pb = pairs(wb);
	if (na < 2 && pa.length < 0.6 * pb.length) return false;
	if (pa.filter((p) => pb.includes(p)).length < 0.8 * pa.length) return false;
	const ua = [...new Set(wa)];
	return ua.filter((w) => !wb.includes(w)).length <= (exact ? 0 : Math.max(1, Math.floor(ua.length / 15)));
}

/** A run of more than three same letters cut to three; the chord line over it loses the spaces under the cut. */
function collapseMelisma(lyric: string, chord: string | null): [string, string | null] {
	if (!/(.)\1{3,}/u.test(lyric)) return [lyric, chord];
	const ly = chars(lyric);
	const ch = chord === null ? null : chars(chord);
	const runs: [number, number][] = [];
	for (let i = 0; i < ly.length; ) {
		let j = i;
		while (j + 1 < ly.length && ly[j + 1] === ly[i]) j++;
		const n = j - i + 1;
		if (n > 3 && trim(ly[i]!) !== '') runs.push([i, n]);
		i = j + 1;
	}
	for (const [start, n] of runs.reverse()) {
		const from = start + 3;
		ly.splice(from, n - 3);
		if (ch && ch.slice(from, from + n - 3).every((c) => trim(c) === '')) ch.splice(from, n - 3);
	}
	return [ly.join(''), ch ? rtrim(ch.join('')) : chord];
}

const lead = (s: string) => strlen(s) - strlen(s.replace(/^ +/, ''));
/** PHP's substr($s, $n): drops n bytes, which here are always leading spaces. */
const dropBytes = (s: string, n: number) => Buffer.from(s).subarray(n).toString();

function processBlockLines(lines: string[]): string[] {
	const out: string[] = [];
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i]!;
		if (isChordLine(line)) {
			const next = lines[i + 1];
			if (next !== undefined && trim(next) !== '' && !isChordLine(next)) {
				// a chord line with its lyric: melisma, then both move left together
				const [ly, chord] = collapseMelisma(next, line);
				const ch = chord!;
				const d = Math.min(lead(ch), lead(ly));
				const ch2 = rtrim(dropBytes(ch, d));
				let ly2 = rtrim(dropBytes(ly, d));
				// a chord at the start and the lyric indented after it (tab sites): the lyric goes to column 0
				const ll = lead(ly2);
				if (ll > 0 && strlen(ch2) <= ll) ly2 = dropBytes(ly2, ll);
				out.push(ch2, ly2);
				i++;
			} else out.push(declutterChordLine(line));
		} else {
			const [ly] = collapseMelisma(line, null);
			out.push(rtrim(ly).replace(/^ +/, ''));
		}
	}
	return out;
}

type Parsed = {
	markerRaw: string;
	lines: string[];
	type: Section;
	sig: string;
	sigFold: string;
	verseCandidate: boolean;
	lyricLines: number;
	lyric: boolean;
	words: Words;
};

function formatOnce(content: string, exact: boolean): string {
	let raw = stripJunk(content.replace(/\r\n?/g, '\n').split('\n'));
	raw = presplit(raw);

	let blocks: string[][] = [];
	let cur: string[] = [];
	for (const l of raw) {
		if (trim(l) === '') {
			if (cur.length) blocks.push(cur);
			cur = [];
		} else cur.push(l);
	}
	if (cur.length) blocks.push(cur);

	// exports often put a blank line between a mark alone and its text: the mark joins the next block
	const joined: string[][] = [];
	for (let i = 0; i < blocks.length; i++) {
		const only = blocks[i]!.length === 1 ? trim(blocks[i]![0]!) : '';
		const opens = only !== '' && (only.endsWith(':') || only.startsWith('['));
		// a mark before a block with a mark of its own ("R:" after a stanza, then "3.") is a repeat, alone
		if (opens && isPureMarker(only) && blocks[i + 1] && !lineStartsSection(blocks[i + 1]![0]!)) joined.push([...blocks[i]!, ...blocks[++i]!]);
		else joined.push(blocks[i]!);
	}
	blocks = joined;

	const parsed: Parsed[] = blocks.map((block) => {
		const [markerRaw, lines] = extractBlockMarker(block);
		let type = sectionType(markerRaw);
		const allChords = lines.length > 0 && lines.every((l) => trim(l) === '' || isChordLine(l));
		if (type === 'none' && allChords) type = 'instrumental';
		const lyricLines = lines.filter((l) => trim(l) !== '' && !isChordLine(l)).length;
		const sig = verseSignature(lines);
		return {
			markerRaw, lines, type, sig, sigFold: verseSignature(lines, true), lyricLines,
			verseCandidate: sig !== '' && type !== 'chorus' && type !== 'bridge' && type !== 'interlude' && !allChords && (type === 'verse' || lyricLines >= 2),
			lyric: false, words: [[], [], 0]
		};
	});

	// a repeat (also with a small change or only part of the text) takes the key of the earlier block
	const refNums = new Set<number>();
	parsed.forEach((p, i) => {
		p.lyric = p.sig !== '' && p.type !== 'bridge' && p.type !== 'interlude';
		p.words = p.lyric ? [blockWords(p.lines), blockChords(p.lines, exact), p.lyricLines] : [[], [], 0];
		const ref = /^(\d+)\.?$/.exec(p.markerRaw);
		if (p.type === 'verse' && p.sig === '' && ref) refNums.add(Number(ref[1]));
		if (!p.lyric) return;
		// the same words in another key stay apart: only words and chords together give a shared key
		p.sigFold += ':' + i;
		for (let j = 0; j < i; j++) {
			if (parsed[j]!.lyric && blockRepeats(p.words, parsed[j]!.words, exact)) {
				p.sigFold = parsed[j]!.sigFold;
				break;
			}
		}
	});

	// a song with no marked parts: the one part that comes back is almost certainly the chorus
	let hasChorus = false;
	const groups = new Map<string, number>();
	for (const p of parsed) {
		if (p.type === 'chorus' || (p.lyric && p.markerRaw !== '')) hasChorus = true;
		if (p.lyric && p.type === 'none') groups.set(p.sigFold, (groups.get(p.sigFold) ?? 0) + 1);
	}
	if (!hasChorus && [...groups.values()].filter((n) => n >= 2).length === 1) {
		const max = Math.max(...groups.values());
		const chorusKey = [...groups].find(([, n]) => n === max)![0];
		for (const p of parsed) if (p.lyric && p.type === 'none' && p.sigFold === chorusKey) p.type = 'chorus';
	}

	// verses get numbers in order of first appearance, shown only for those that repeat
	const sigCount = new Map<string, number>();
	const sigOrd = new Map<string, number>();
	let ord = 0;
	for (const p of parsed) {
		if (!p.verseCandidate || p.type === 'chorus') continue;
		sigCount.set(p.sigFold, (sigCount.get(p.sigFold) ?? 0) + 1);
		if (!sigOrd.has(p.sigFold)) sigOrd.set(p.sigFold, ++ord);
	}
	const sigNum = new Map<string, number>();
	for (const [sig, n] of sigOrd) if ((sigCount.get(sig) ?? 0) >= 2 || refNums.has(n)) sigNum.set(sig, n);

	const out: string[] = [];
	const chorusSeen = new Set<string>();
	const verseSeen = new Set<string>();
	for (const p of parsed) {
		const implicitChorus = p.lyric && p.type !== 'chorus' && chorusSeen.has(p.sigFold);
		let marker: string | null = null;
		switch (p.type) {
			case 'verse':
				marker = p.sig === '' ? p.markerRaw.replace(/\.+$/, '') + '.' : sigNum.has(p.sigFold) ? `${sigNum.get(p.sigFold)}.` : null;
				break;
			case 'chorus':
				marker = p.sigFold === '' || chorusSeen.has(p.sigFold) ? '®' : '®:';
				break;
			case 'bridge':
				marker = 'B:';
				break;
			case 'interlude':
				marker = 'Medzihra';
				break;
			case 'instrumental':
				// a named intro or outro of chords keeps its name, so "Predohra: C G" is not left as chords no one knows the
				// place of; one with words is a verse or the chorus sung again, below
				if (p.sig === '') marker = /predohra|intro|úvod/iu.test(p.markerRaw) ? 'Predohra' : /dohra|outro|coda/iu.test(p.markerRaw) ? 'Dohra' : /solo/iu.test(p.markerRaw) ? 'Solo' : null;
				break;
			case 'other':
				marker = p.markerRaw !== '' ? p.markerRaw : null;
				break;
		}
		if (implicitChorus) marker = '®';

		// a verse sung again is only its number, as the chorus is only ®
		let drop = implicitChorus;
		if (p.verseCandidate && p.type !== 'chorus' && !implicitChorus) {
			if (verseSeen.has(p.sigFold)) drop = true;
			verseSeen.add(p.sigFold);
			if (marker === null && sigNum.has(p.sigFold)) marker = `${sigNum.get(p.sigFold)}.`;
		}
		if (p.type === 'chorus') {
			if (p.sigFold === '' || chorusSeen.has(p.sigFold)) drop = true;
			else chorusSeen.add(p.sigFold);
		}

		const body = drop ? [] : processBlockLines(p.lines);
		if (marker !== null && /^(®:?|\d+\.)$/u.test(marker)) {
			if (!body.length) {
				// "®" or "1." sung again stands right under the stanza before it
				if (out.at(-1) === '') out.pop();
				out.push(marker.replace(/:$/u, ''), '');
				continue;
			}
			// "®:" and "1." open their first sung line; the chord line over it moves right as far
			const at = !isChordLine(body[0]!) ? 0 : body[1] !== undefined && !isChordLine(body[1]) ? 1 : -1;
			if (at >= 0) {
				body[at] = `${marker} ${body[at]}`;
				if (at === 1) body[0] = ' '.repeat(chars(marker).length + 1) + body[0];
				marker = null;
			}
		}
		if (marker !== null) out.push(marker);
		out.push(...body, '');
	}
	return normalizeOutput(out.join('\n'));
}

/** Formats until the result is stable: some sources show a mark only after the first pass. exact: see blockRepeats. */
export function formatFinal(content: string, exact = false): string {
	let current = content;
	for (let pass = 0; pass < 8; pass++) {
		const next = formatOnce(current, exact);
		if (next === current) return next;
		current = next;
	}
	throw new Error('Formátovač sa neustálil po 8 priechodoch.');
}

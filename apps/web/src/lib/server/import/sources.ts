// Songs from a link: one reader per site, a fallback for any other page, and the search for a YouTube video. What
// each site's reader finds is promised in lib/importSites.ts; scripts/import-live.ts checks it on the real sites.
// supermusic.cz and pisnicky-akordy.cz show a song only to a browser that proves itself; the import does not get
// around it and says to paste the song instead.
import { detectLanguage, type IrLine, normalizeChord, renderIr, type Segment } from './chords.ts';
import { formatFinal } from './format.ts';
import { byClass, decodeEntities, type HTMLElement, nodeText, parseHtml, titleOf } from './html.ts';
import { markedToIr, plaintextToIr, splitTitleArtist, stripSongMeta, tokens } from './text.ts';

/** `slovak`: the reader already wrote B and H the Slovak way, whatever the song's language. */
export type Scrape = { title: string; artist: string; ir: IrLine[]; confidence: number; source: string; capo?: number; youtube?: string; slovak?: boolean };
export type Fetched = { ok: true; title: string; artist: string; content: string; capo: number; youtube: string; source: string; url: string; confidence: number }
	| { ok: false; error: string };

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36';

async function fetchPage(url: string, timeoutMs = 25_000) {
	// tests only: PARTSHEET_SIET sends the same request to a stand-in server, ?url= holding the real address
	const siet = process.env.PARTSHEET_SIET;
	const res = await fetch(siet ? `${siet}/?url=${encodeURIComponent(url)}` : url, {
		headers: { 'user-agent': UA, 'accept-language': 'sk,cs;q=0.9,en;q=0.8' },
		redirect: 'follow',
		signal: AbortSignal.timeout(timeoutMs)
	});
	return { status: res.status, url: siet ? url : res.url || url, body: await res.text() };
}

const inner = (el: HTMLElement) => el.innerHTML;
const brToNewline = (s: string) => s.replace(/<br\s*\/?>/gi, '\n');
const stripTags = (s: string) => s.replace(/<[^>]+>/g, '');

/** Names for the artist's field: each once, as many as fit (a longer list is taken for a broken title). */
function names(list: string[]): string {
	let out = '';
	for (const n of new Set(list.map((x) => x.replace(/\s+/gu, ' ').trim()).filter(Boolean))) {
		const more = out ? `${out}, ${n}` : n;
		if (out && more.length > 40) break;
		out = more;
	}
	return out;
}

const watch = (id: string) => `https://www.youtube.com/watch?v=${id}`;

/** The video a song's page shows or links, or ''. */
function videoIn(html: string): string {
	const m = /youtube(?:-nocookie)?\.com\/(?:embed\/|watch\?v=)([\w-]{11})(?![\w-])/.exec(html) ?? /youtu\.be\/([\w-]{11})(?![\w-])/.exec(html);
	return m ? watch(m[1]!) : '';
}

function scrapeSupermusic(html: string): Scrape {
	const node = parseHtml(html).querySelector('#chordText');
	let ir: IrLine[] = [];
	let marked = false;
	if (node) {
		let s = brToNewline(inner(node));
		s = s.replace(/<a[^>]*\bdata-original="([^"]*)"[^>]*>.*?<\/a>/gis, (_, c: string) => {
			marked = true;
			return `\x01${c}\x01`;
		});
		ir = markedToIr(stripTags(s));
	}
	const [title, artist] = splitTitleArtist(titleOf(html).replace(/\s*\|.*$/su, ''));
	return { title, artist, ir, confidence: !node ? 0.2 : marked ? 0.9 : 0.35, source: 'supermusic.cz' };
}

function scrapeBrnkni(html: string): Scrape {
	const root = parseHtml(html);
	const node = byClass(root, 'chordpad');
	const ir = node ? markedToIr(stripTags(brToNewline(inner(node)).replace(/<span[^>]*>([^<]*)<\/span>/gi, '\x01$1\x01'))) : [];
	// <h1>Song <span>Akordy</span></h1> <h2><a>Artist</a></h2>
	root.querySelector('h1 span')?.remove();
	const artist = nodeText(root.querySelector('h2 a')).replace(/^Neznámý interpret$/u, '');
	return { title: nodeText(root.querySelector('h1')), artist, ir, confidence: node ? 0.85 : 0.2, source: 'brnkni.cz', youtube: videoIn(html) };
}

export function scrapeMladeznicky(html: string): Scrape {
	const root = parseHtml(html);
	const node = byClass(root, 'accord');
	let ir: IrLine[] = [];
	if (node) {
		// <strong><span>[</span>f<sup>#</sup><span>]</span></strong> → \x01f#\x01: the sup holds the rest of the chord (#, 7, dim)
		// only <br> ends a line: the page's own newline after each <br /> would make every line a stanza
		const s = brToNewline(inner(node).replace(/\n/g, '')).replace(/<strong>\s*<span>\[<\/span>([^<]*)<sup>(.*?)<\/sup>.*?<\/strong>/gis, (_, root: string, rest: string) => `\x01${root}${stripTags(rest)}\x01`);
		ir = markedToIr(stripTags(s));
	}
	let title = nodeText(root.querySelector('h1#category'));
	if (title === '') title = nodeText(root.querySelector('h1'));
	let artist = '';
	for (const p of root.querySelectorAll('[class*="post"]')) {
		const m = /Autor:\s*(.+)$/u.exec(p.textContent);
		if (m) {
			artist = m[1]!.trim().split(/\s+-\s+|\(/u)[0]!.trim();
			break;
		}
	}
	return { title, artist, ir, confidence: node ? 0.85 : 0.2, source: 'mladeznickyspevnik.sk', youtube: videoIn(html) };
}

const hasClass = (el: HTMLElement, cls: string) => el.classList.contains(cls);

/** "chorus: 2x" opens a part sung twice, "chorus 2x" without the colon only says to sing it again. */
function mark4334(comment: string): { mark: string; opens: boolean; times: number } {
	const m = /^(.*?)\s*(:?)\s*(?:(\d+)\s*x)?$/iu.exec(comment)!;
	const word = m[1]!.trim();
	const mark = /^\d+$/.test(word) ? `${word}.` : /^bridge(\s+\d+)?$/i.test(word) ? 'B:' : `[${word}]`;
	return { mark, opens: m[2] === ':', times: Number(m[3] ?? 1) };
}

export function scrape4334(html: string): Scrape {
	const root = parseHtml(html);
	const cont = byClass(root, 'chordwp-container');
	const ir: IrLine[] = [];
	if (cont) {
		// the lines of the part being read, which "2x" at its head wraps in /: :/
		let part: Extract<IrLine, { type: 'lyric' }>[] = [];
		let times = 1;
		const close = () => {
			if (times > 1 && part.length) {
				part[0]!.segments.unshift({ chord: '', text: '/: ' });
				part.at(-1)!.segments.push({ chord: '', text: times > 2 ? ` :/ ${times}x` : ' :/' });
			}
			part = [];
			times = 1;
		};
		// a chord before the first word or after the last one stands in a side box next to the row, in the same wrapper
		for (const row of cont.querySelectorAll('div.chwp-lyrics-row-wrapper, span.chwp-comment')) {
			if (hasClass(row, 'chwp-comment')) {
				const txt = row.textContent.trim();
				if (txt === '') continue;
				close();
				// "1 + 2": both stanzas again
				if (/^\d+(\s*\+\s*\d+)+$/.test(txt)) {
					for (const n of txt.split('+')) ir.push({ type: 'blank' }, { type: 'marker', text: `${n.trim()}.` }, { type: 'blank' });
					continue;
				}
				const m = mark4334(txt);
				ir.push({ type: 'blank' }, { type: 'marker', text: m.mark });
				if (m.opens) times = m.times;
				else ir.push({ type: 'blank' });
				continue;
			}
			const segments: Segment[] = [];
			const chords: string[] = [];
			for (const wrap of row.querySelectorAll('span.chwp-chord-lyrics-wrapper')) {
				const parts = wrap.querySelectorAll('span.chwp-chord')
					.filter((c) => !hasClass(c, 'chwp-empty-chord'))
					.map((c) => c.textContent.replace(/[\s\u00a0]/gu, ''))
					.filter((c) => c !== '');
				const words = wrap.querySelectorAll('span.chwp-words').map((w) => w.textContent.replaceAll('\u00a0', ' ')).join('');
				segments.push({ chord: parts.join(' '), text: words });
				chords.push(...parts);
			}
			if (segments.map((s) => s.text).join('').trim() !== '') {
				const line = { type: 'lyric' as const, segments };
				part.push(line);
				ir.push(line);
			} else ir.push(chords.length ? { type: 'chordonly', chords } : { type: 'blank' });
		}
		close();
	}
	const artist = names(root.querySelectorAll('.entry-meta a[href*="/umelci/"]').map(nodeText));
	return { title: nodeText(root.querySelector('h1')), artist, ir, confidence: cont ? 0.9 : 0.2, source: '4334.sk', youtube: videoIn(html) };
}

function scrapeProscholy(html: string): Scrape {
	const root = parseHtml(html);
	const cont = byClass(root, 'song-lyrics') ?? (root.querySelector('.song-part') ? root : null);
	const ir: IrLine[] = [];
	if (cont) {
		for (const part of cont.querySelectorAll('.song-part')) {
			// a part of nothing but comments is the site's note about the notation, not words to sing
			const sung = part.querySelectorAll('.song-line').filter((l) => l.textContent.trim() !== '' && !hasClass(l, 'song-line--comment'));
			if (!sung.length) continue;
			const refrain = hasClass(part, 'song-part-refrain');
			let refrainMarked = false;
			for (const line of part.querySelectorAll('.song-line')) {
				const segments: Segment[] = [];
				const tag = byClass(line, 'song-part-tag')?.textContent.trim() ?? '';
				if (refrain && !refrainMarked) {
					ir.push({ type: 'marker', text: '®:' });
					refrainMarked = true;
				} else if (tag !== '') segments.push({ chord: '', text: tag + ' ' });
				for (const ch of line.querySelectorAll('.chord')) {
					const part = (cls: string) => byClass(ch, cls)?.textContent ?? '';
					let chord = (part('chord-base') + part('chord-variant') + part('chord-extension')).trim();
					const bass = byClass(ch, 'chord-bass');
					if (bass && bass.textContent.trim() !== '') chord += '/' + bass.textContent.replaceAll('/', '').trim();
					segments.push({ chord: chord.replaceAll('​', '').trim(), text: part('chord-text') });
				}
				ir.push(segments.length ? { type: 'lyric', segments } : { type: 'blank' });
			}
			ir.push({ type: 'blank' });
		}
	}
	let title = titleOf(html).replace(/\s*[–-]\s*(ProScholy|Zpěvník).*$/iu, '').trim();
	if (title === '') title = nodeText(root.querySelector('h1'));
	// the authors; those of a translation only (title="text") when the song names no other
	const authors = byClass(root, 'author-label')?.querySelectorAll('a[href^="/autor/"]') ?? [];
	const own = authors.filter((a) => !a.getAttribute('title'));
	return {
		title, artist: names((own.length ? own : authors).map(nodeText)), ir, confidence: cont ? 0.9 : 0.2, source: 'zpevnik.proscholy.cz',
		capo: proscholyCapo(html), youtube: videoIn(html)
	};
}

/** The page's data is one JSON list where "capo",157 means: the capo is the 157th item. */
function proscholyCapo(html: string): number {
	const data = /<script[^>]*id="__NUXT_DATA__"[^>]*>(.*?)<\/script>/s.exec(html)?.[1] ?? '';
	const at = /"capo",(\d+)/.exec(data)?.[1];
	if (!at) return 0;
	try {
		return Number((JSON.parse(data) as unknown[])[Number(at)]) || 0;
	} catch {
		return 0;
	}
}

function scrapePisnicky(html: string): Scrape {
	let ir: IrLine[] = [];
	const pre = /<pre[^>]*>(.*?)<\/pre>/is.exec(html);
	if (pre) {
		let s = brToNewline(pre[1]!).replace(/<span[^>]*class=["']?akord["']?[^>]*>(.*?)<\/span>/gis, '$1');
		ir = plaintextToIr(decodeEntities(stripTags(s)));
	}
	let [title, artist] = splitTitleArtist(titleOf(html).replace(/\s*-\s*akordy a text.*$/iu, ''), true);
	if (title === '') {
		for (const h of parseHtml(html).querySelectorAll('h1')) {
			const t = nodeText(h);
			if (t !== '' && !/akordy/i.test(t)) {
				title = t;
				break;
			}
		}
	}
	return { title, artist, ir, confidence: ir.length ? 0.9 : 0.2, source: 'pisnicky-akordy.cz' };
}

/** What songs.worshipleaderapp.com/api/get answers about a song. `virtual`: taken over from the song in another language. */
export type WorshipSong = {
	title: string; lang: string; songkey?: string | null; capo?: number | null; songxml?: string | null;
	info?: { type: string; value: string; virtual?: number }[];
	files?: { type: string; virtual?: number; video_details?: { type: string; id: string } }[];
};
const WORSHIP_MARK: Record<string, string> = { chorus: '®:', bridge: 'B:', prechorus: 'Pre-Chorus', verse: '' };
const ONE_CHORD = /[A-H][#b]?(?:maj|min|mi|m|dim|aug|sus|add|\+|\d)*(?:\/[A-H][#b]?)?/g;

/** The app writes a song as <verse>, <chorus>, <bridge>, <prechorus> and <repeat> with <chord> inside the words. */
export function readWorship(d: WorshipSong): Scrape {
	const xml = d.songxml ?? '';
	const flat = (c: string) => decodeEntities(c).replaceAll('&', 'b');
	const all = [...xml.matchAll(/<chord>(.*?)<\/chord>/gis)].map((m) => flat(m[1]!)).join(' ');
	// H and B, B& and B, or only B: then the key says whether B is the flat one (F, C, D minor…) or the natural one
	const english = !/H/.test(all) && (d.lang === 'en' || /Bb/.test(all) || !/^([BCF]|[ABDEG][b&]|[CDFG]m)$/.test(d.songkey ?? ''));
	// one <chord> may hold more of them ("D Em C", "DmG") or one in brackets
	const chords = (c: string) => {
		const bare = flat(stripTags(c)).replace(/[()\s]+/g, ' ').trim();
		const each = bare.match(ONE_CHORD) ?? [];
		return (each.join('') === bare.replaceAll(' ', '') ? each : bare.split(' ')).map((x) => normalizeChord(x, english)).join(' ');
	};
	const marked = xml.replace(/\r?\n/g, '').replace(/<br\s*\/?>/gi, '\n')
		.replace(/<(verse|chorus|bridge|prechorus)[^>]*>\s*/gi, (_, t: string) => `\n\n${WORSHIP_MARK[t.toLowerCase()]}\n`)
		.replace(/<\/(verse|chorus|bridge|prechorus)>/gi, '\n\n')
		.replace(/<repeat[^>]*>/gi, '/: ').replace(/\s*<\/repeat>/gi, ' :/')
		.replace(/<chord>(.*?)<\/chord>/gis, (_, c: string) => `\x01${chords(c)}\x01`);
	const by = (d.info ?? []).filter((i) => ['wordsandmusic', 'words', 'music'].includes(i.type) && !/^Kresťanské/u.test(i.value));
	const own = by.filter((i) => !i.virtual);
	// "Wade, John Francis (circa 1710-1786)" → "John Francis Wade"
	const name = (v: string) => v.replace(/^([^,]+), ([^,(]+?)\s*\([^)]*\d{4}[^)]*\)$/u, '$2 $1').replace(/\s*\([^)]*\d{4}[^)]*\)$/u, '');
	const video = (d.files ?? []).find((f) => f.type === 'video' && !f.virtual && f.video_details?.type === 'youtube')?.video_details?.id ?? '';
	const ir = markedToIr(stripTags(marked));
	return {
		title: d.title, artist: names((own.length ? own : by).map((i) => name(i.value))), ir, confidence: 0.95, source: 'worshipleaderapp.com',
		// a song in the app may say 18: the same chords sound right at 6
		capo: (d.capo ?? 0) % 12, youtube: /^[\w-]{11}$/.test(video) ? watch(video) : '', slovak: true
	};
}

/** The number of the song in an address of the app: #songinfo?song_id=63339, song.html?song_id=63339, /gloria-i63339. */
export const worshipId = (url: string) => /[?&]song_id=(\d+)/.exec(url)?.[1] ?? /-i(\d+)(?:$|[?#])/.exec(url)?.[1] ?? '';

async function fetchWorship(url: string): Promise<Scrape | string> {
	const id = worshipId(url);
	if (!id) return 'Tento odkaz nevedie na jednu pieseň. Otvor ju vo Worship Leader a skopíruj adresu, v ktorej je song_id.';
	const page = await fetchPage(`https://songs.worshipleaderapp.com/api/get?id=${id}`);
	if (page.status >= 400) return `Worship Leader vrátil chybu ${page.status}.`;
	const { data } = JSON.parse(page.body) as { data?: WorshipSong | WorshipSong[] | null };
	const song = Array.isArray(data) ? data[0] : data;
	return song?.title ? readWorship(song) : `Pieseň ${id} Worship Leader nemá.`;
}

function scrapeGeneric(html: string): Scrape {
	const pre = /<pre[^>]*>(.*?)<\/pre>/is.exec(html);
	let text: string;
	if (pre) text = decodeEntities(stripTags(pre[1]!));
	else {
		const clean = html.replace(/<(script|style)[^>]*>.*?<\/\1>/gis, '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|h[1-6])>/gi, '\n');
		text = decodeEntities(stripTags(clean));
	}
	const [title, artist] = splitTitleArtist(titleOf(html).replace(/\s*[|-].*$/s, ''));
	return { title, artist, ir: plaintextToIr(text), confidence: 0.4, source: 'generic' };
}

const SOURCES: [string, string][] = [
	['supermusic', 'supermusic'], ['4334.sk', '4334'], ['proscholy', 'proscholy'], ['mladeznickyspevnik', 'mladeznicky'],
	['brnkni', 'brnkni'], ['pisnicky-akordy', 'pisnicky'], ['worshipleaderapp', 'worship'], ['ultimate-guitar', 'ultimate']
];
const host = (url: string) => {
	try {
		return new URL(url).hostname.toLowerCase();
	} catch {
		return '';
	}
};

function detectSource(url: string): string {
	const h = host(url);
	return SOURCES.find(([needle]) => h.includes(needle))?.[1] ?? 'generic';
}

/** English tab sites write B for B natural; there it becomes H. */
const ENGLISH = ['ultimate-guitar', 'e-chords', 'azchords', 'chordie', 'guitaretab', 'songsterr', 'tabs4acoustic', 'chordu', 'cowboylyrics'];
const KNOWN_SK = new Set(['supermusic', '4334', 'proscholy', 'mladeznicky', 'brnkni', 'pisnicky']);

const READERS: Record<string, (html: string) => Scrape> = {
	supermusic: scrapeSupermusic, '4334': scrape4334, proscholy: scrapeProscholy, mladeznicky: scrapeMladeznicky,
	brnkni: scrapeBrnkni, pisnicky: scrapePisnicky
};

/** Reads a song from a page given as HTML; the address says which reader and which B. */
function songFromHtml(html: string, url: string): Omit<Extract<Fetched, { ok: true }>, 'ok'> & { ir: IrLine[] } {
	return songFromScrape((READERS[detectSource(url)] ?? scrapeGeneric)(html), url);
}

function songFromScrape(out: Scrape, url: string): ReturnType<typeof songFromHtml> {
	const src = detectSource(url);
	const lyrics = out.ir.flatMap((l) => (l.type === 'lyric' ? l.segments.map((s) => s.text) : [])).join(' ');
	const english = !out.slovak && (ENGLISH.some((e) => host(url).includes(e)) || (!KNOWN_SK.has(src) && detectLanguage(lyrics) === 'en'));
	const [meta, body] = stripSongMeta(renderIr(out.ir, english));
	return {
		title: out.title, artist: out.artist, content: formatFinal(body), capo: out.capo || meta.capo, youtube: out.youtube ?? '',
		source: out.source, url, confidence: out.confidence, ir: out.ir
	};
}

/** A page that asks the browser to prove work before it shows the song. */
const challenged = (html: string) => /_sm_verified=|\/js\/smc\.js|proof.of.work|challenge-platform|cf-chl-|challenges\.cloudflare\.com/i.test(html);

/** Fetches the page and reads the song from it. */
export async function songFromUrl(url: string): Promise<Fetched> {
	let song;
	try {
		if (detectSource(url) === 'worship') {
			const read = await fetchWorship(url);
			if (typeof read === 'string') return { ok: false, error: read };
			song = songFromScrape(read, url);
		} else {
			const page = await fetchPage(url);
			const bad = page.status >= 400 || page.body === '';
			// a song's own page may carry Cloudflare's script too: it is a challenge only when the song is not there
			song = bad ? undefined : songFromHtml(page.body, page.url);
			if (challenged(page.body) && (bad || !song || song.confidence <= 0.4)) {
				return { ok: false, error: `${host(url).replace(/^www\./, '')} ukáže pieseň len prehliadaču. Otvor ju, skopíruj text s akordmi a vlož ho do Textu.` };
			}
			if (!song) return { ok: false, error: `Stránka vrátila chybu ${page.status}.` };
		}
	} catch (e) {
		return { ok: false, error: `Stránka neodpovedá (${e instanceof Error ? e.message : String(e)}).` };
	}
	if (!song.ir.length || song.content.trim() === '') return { ok: false, error: 'Na stránke sa nenašla pieseň.' };
	const { ir: _, ...rest } = song;
	return { ok: true, ...rest };
}

/** The first video YouTube finds for the song, or ''. */
export type Video = { id: string; title: string; channel: string };

/** The videos of a YouTube search page, in its order: id, name and channel. */
export function youtubeResults(page: string): Video[] {
	const text = (piece: string, field: string) => {
		const m = new RegExp(`"${field}":\\{"runs":\\[\\{"text":"((?:[^"\\\\]|\\\\.)*)"`).exec(piece);
		return m ? (JSON.parse(`"${m[1]}"`) as string) : '';
	};
	return page.split('"videoRenderer":{"videoId":"').slice(1).flatMap((piece) => {
		const id = piece.slice(0, 11);
		const title = text(piece, 'title');
		return /^[\w-]{11}$/.test(id) && title ? [{ id, title, channel: text(piece, 'ownerText') || text(piece, 'longBylineText') }] : [];
	});
}

/**
 * Is the video this song? Every word of the title is in the video's name (one may be missing from a long title), and
 * a word of the artist in its name or channel. Without an artist no video fits. The first search result alone was
 * right for 3 songs of 13.
 */
export function videoFits(v: Video, title: string, artist: string): boolean {
	const name = new Set(tokens(v.title));
	const want = tokens(title);
	if (!want.length || want.filter((w) => !name.has(w)).length > (want.length > 4 ? 1 : 0)) return false;
	const have = new Set(tokens(`${v.title} ${v.channel}`));
	const who = tokens(artist).filter((w) => w.length >= 3);
	return who.some((w) => have.has(w));
}

/** The first video of a search that fits the song, or '' when none of them does. */
export async function youtubeSearch(title: string, artist: string): Promise<string> {
	const q = `${artist} ${title}`.trim();
	if (q === '') return '';
	try {
		const page = await fetchPage('https://www.youtube.com/results?search_query=' + encodeURIComponent(q), 15_000);
		const v = youtubeResults(page.body).slice(0, 10).find((x) => videoFits(x, title, artist));
		return v ? `https://www.youtube.com/watch?v=${v.id}` : '';
	} catch {
		return '';
	}
}

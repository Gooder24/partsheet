// Songs from a link: one reader per site the old import knew (php/import/scrapers.php), a fallback for any
// other page, and the search for a YouTube video. supermusic.cz shows its songs only after a proof-of-work in the
// browser since October 2026; the import does not get around it and says to paste the song instead.
import { detectLanguage, type IrLine, renderIr, type Segment } from './chords.ts';
import { formatFinal } from './format.ts';
import { byClass, decodeEntities, type HTMLElement, nodeText, parseHtml, titleOf } from './html.ts';
import { markedToIr, plaintextToIr, splitTitleArtist } from './text.ts';

export type Scrape = { title: string; artist: string; ir: IrLine[]; confidence: number; source: string };
export type Fetched = { ok: true; title: string; artist: string; content: string; source: string; url: string; confidence: number }
	| { ok: false; error: string };

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36';

export async function fetchPage(url: string, timeoutMs = 25_000) {
	const res = await fetch(url, {
		headers: { 'user-agent': UA, 'accept-language': 'sk,cs;q=0.9,en;q=0.8' },
		redirect: 'follow',
		signal: AbortSignal.timeout(timeoutMs)
	});
	return { status: res.status, url: res.url || url, body: await res.text() };
}

const inner = (el: HTMLElement) => el.innerHTML;
const brToNewline = (s: string) => s.replace(/<br\s*\/?>/gi, '\n');
const stripTags = (s: string) => s.replace(/<[^>]+>/g, '');

export function scrapeSupermusic(html: string): Scrape {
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

export function scrapeBrnkni(html: string): Scrape {
	const node = byClass(parseHtml(html), 'chordpad');
	const ir = node ? markedToIr(stripTags(brToNewline(inner(node)).replace(/<span[^>]*>([^<]*)<\/span>/gi, '\x01$1\x01'))) : [];
	// "Artist - Song akordy a text písně - Brnkni.cz"
	const t = titleOf(html).replace(/\s+akordy(?![\p{L}\p{N}_]).*$/iu, '').replace(/\s*-\s*Brnkni.*$/iu, '');
	const [title, artist] = splitTitleArtist(t, true);
	return { title, artist, ir, confidence: node ? 0.85 : 0.2, source: 'brnkni.cz' };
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
	return { title, artist, ir, confidence: node ? 0.85 : 0.2, source: 'mladeznickyspevnik.sk' };
}

const hasClass = (el: HTMLElement, cls: string) => el.classList.contains(cls);

export function scrape4334(html: string): Scrape {
	const root = parseHtml(html);
	const cont = byClass(root, 'chordwp-container');
	const ir: IrLine[] = [];
	if (cont) {
		for (const row of cont.querySelectorAll('div.chwp-lyrics-row, span.chwp-comment')) {
			if (hasClass(row, 'chwp-comment')) {
				const txt = row.textContent.trim();
				// " 1:" → "1.", "R:" stays
				if (txt !== '') ir.push({ type: 'marker', text: txt.replace(/^(\d+):$/, '$1.') });
				continue;
			}
			const segments: Segment[] = [];
			const chords: string[] = [];
			for (const wrap of row.querySelectorAll('span.chwp-chord-lyrics-wrapper')) {
				const parts = wrap.querySelectorAll('span.chwp-chord')
					.filter((c) => !hasClass(c, 'chwp-empty-chord'))
					.map((c) => c.textContent.replaceAll(' ', '').trim())
					.filter((c) => c !== '');
				const words = byClass(wrap, 'chwp-words');
				segments.push({ chord: parts.join(' '), text: words ? words.textContent.replaceAll(' ', ' ') : '' });
				chords.push(...parts);
			}
			if (hasClass(row, 'chwp-no-lyrics-in-line')) {
				if (chords.length) ir.push({ type: 'chordonly', chords });
			} else if (segments.map((s) => s.text).join('').trim() === '' && !chords.length) ir.push({ type: 'blank' });
			else ir.push({ type: 'lyric', segments });
		}
	}
	const album = byClass(root, 'song-album-title');
	return { title: nodeText(root.querySelector('h1')), artist: album ? nodeText(album) : '', ir, confidence: cont ? 0.9 : 0.2, source: '4334.sk' };
}

export function scrapeProscholy(html: string): Scrape {
	const root = parseHtml(html);
	const cont = byClass(root, 'song-lyrics') ?? (root.querySelector('.song-part') ? root : null);
	const ir: IrLine[] = [];
	if (cont) {
		for (const part of cont.querySelectorAll('.song-part')) {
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
					if (!hasClass(ch, 'chord')) continue;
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
	return { title, artist: nodeText(root.querySelector('[class*="song-authors"]')), ir, confidence: cont ? 0.9 : 0.2, source: 'zpevnik.proscholy.cz' };
}

export function scrapePisnicky(html: string): Scrape {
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

export function scrapeGeneric(html: string): Scrape {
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

export function detectSource(url: string): string {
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

/** The artist from the address where the page has it (brnkni: /a/<artist>/<song>/). */
function artistFromUrl(url: string, src: string): string {
	if (src !== 'brnkni') return '';
	let path = '';
	try {
		path = new URL(url).pathname;
	} catch {
		return '';
	}
	const segs = path.split('/').filter(Boolean);
	if (segs.length < 3) return '';
	return decodeURIComponent(segs[1]!).replace(/[-_]/g, ' ').trim().toLowerCase().replace(/(^|\s)\p{L}/gu, (c) => c.toUpperCase());
}

/** Reads a song from a page given as HTML; the address says which reader and which B. */
export function songFromHtml(html: string, url: string): Omit<Extract<Fetched, { ok: true }>, 'ok'> & { ir: IrLine[] } {
	const src = detectSource(url);
	const out = (READERS[src] ?? scrapeGeneric)(html);
	if (out.artist.trim() === '') out.artist = artistFromUrl(url, src);
	const lyrics = out.ir.flatMap((l) => (l.type === 'lyric' ? l.segments.map((s) => s.text) : [])).join(' ');
	const english = ENGLISH.some((e) => host(url).includes(e)) || (!KNOWN_SK.has(src) && detectLanguage(lyrics) === 'en');
	return { title: out.title, artist: out.artist, content: formatFinal(renderIr(out.ir, english)), source: out.source, url, confidence: out.confidence, ir: out.ir };
}

/** A page that asks the browser to prove work before it shows the song. */
const challenged = (html: string) => /_sm_verified=|proof.of.work|challenge-platform|cf-chl-/i.test(html);

/** Fetches the page and reads the song from it. */
export async function songFromUrl(url: string): Promise<Fetched> {
	let page;
	try {
		page = await fetchPage(url);
	} catch (e) {
		return { ok: false, error: `Stránka neodpovedá (${e instanceof Error ? e.message : String(e)}).` };
	}
	if (challenged(page.body) && detectSource(url) === 'supermusic') {
		return { ok: false, error: 'supermusic.cz ukáže pieseň len prehliadaču. Otvor ju, skopíruj text s akordmi a vlož ho do Textu.' };
	}
	if (page.status >= 400 || page.body === '') return { ok: false, error: `Stránka vrátila chybu ${page.status}.` };
	const song = songFromHtml(page.body, page.url);
	if (!song.ir.length || song.content.trim() === '') return { ok: false, error: 'Na stránke sa nenašla pieseň.' };
	const { ir: _, ...rest } = song;
	return { ok: true, ...rest };
}

/** The first video YouTube finds for the song, or ''. */
export async function youtubeSearch(title: string, artist: string): Promise<string> {
	const q = `${artist} ${title}`.trim();
	if (q === '') return '';
	try {
		const page = await fetchPage('https://www.youtube.com/results?search_query=' + encodeURIComponent(q), 15_000);
		const m = /"videoId":"([\w-]{11})"/.exec(page.body);
		return m ? `https://www.youtube.com/watch?v=${m[1]}` : '';
	} catch {
		return '';
	}
}

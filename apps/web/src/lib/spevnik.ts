// The whole songbook in the phone (src/service-worker): every public song once, and beside them what the pages are put
// together from. The phone makes the data of a page from it (pageOf), the same the server's load would send to someone
// who sees no private song (lib/server/spevnik.test.ts compares the two).
import { lyricsOf, transposeContent } from '@partsheet/engine';
import { stepsTo } from './key.ts';
import { FIRST, isMode } from './modes.ts';
import { SITE } from './web.ts';
import { defaultPart, type Notes, type PartId } from './notes/parts.ts';
import { searchOffline, type Searched } from './search.ts';
import { bookList, neighbours, unique, type SongList } from './songList.ts';
import type { Kam } from './spolocenstva.ts';
import type { FeedDay, songbooks } from './server/manager.ts';
import type { Program, zoznamProgramov } from './server/program.ts';
import type { categories, facets, SearchIndex, SongListItem, songs } from './server/songs.ts';
import type { BookSource } from './server/songSources.ts';

/** The shape of what the phone keeps. Another number makes every phone download the songbook again. A build from before
 *  24. 12. 2026 reads the words of a song, which are no longer kept: going back to one, give it another number too. */
export const FORMAT = 2;

/** Its words alone (lyrics) are worked out from its text in the phone. */
export type WholeSong = Omit<ReturnType<typeof songs>[number], 'lyrics'> & { sources: BookSource[]; hodiSa: { na: string; potvrdene: boolean } | null; notes: Notes | null };
export type KeptBook = {
	id: number; name: string; description: string; modified: string; ownerId: number | null; owner: string | null;
	/** the songs of a chapter by id, and the key each is played in here */
	chapters: { name: string; songs: number[] }[]; keys: Record<string, string>;
	kam: Kam; program: Program | null;
};
/** Everything but the songs. */
export type Frame = {
	categories: ReturnType<typeof categories>; facets: ReturnType<typeof facets>;
	manager: { books: (ReturnType<typeof songbooks>[number] & { kam: Kam })[]; programy: (ReturnType<typeof zoznamProgramov>[number] & { kam: Kam })[]; days: FeedDay[] };
	books: KeptBook[];
	/** the song Nastavenia shows as the example card */
	preview: number | null;
};
/** Who is signed in on this phone: what their pages say more than everyone's. */
export type Me = {
	name: string; part: PartId; admin: boolean;
	/** sees private songs: their lists come from the server, the phone keeps none of those */
	seesPrivate: boolean;
	/** the public songs and the songbooks they may edit (an admin may edit every one) */
	songs: number[]; books: number[];
	/** the songs their pages send to a check with the video */
	checks: number[];
};
export type State = { v: string; me: Me | null; songs?: [id: number, v: string][]; frame?: Frame };

export type Songbook = { songs: WholeSong[]; byId: Map<number, WholeSong>; frame: Frame };
export const songbookOf = (songs: WholeSong[], frame: Frame): Songbook => ({ songs, byId: new Map(songs.map((s) => [s.id, s])), frame });

const listed = ({ id, title, artist, category, public: seen, nsfw, needsReview, difficulty, views, tags, ord, instruments, tempo }: WholeSong): SongListItem =>
	({ id, title, artist, category, public: seen, nsfw, needsReview, difficulty, views, tags, ...(ord ? { ord } : {}), instruments, tempo, line: null });

function bookOf(s: Songbook, id: number) {
	const b = s.frame.books.find((x) => x.id === id);
	if (!b) return null;
	const { kam, program, keys, chapters, ...book } = b;
	return { kam, program, book: { ...book, chapters: chapters.map((c) => ({ name: c.name, songs: c.songs.flatMap((id) => { const x = s.byId.get(id); return x ? [{ ...listed(x), key: keys[id] ?? null }] : []; }) })) } };
}

// zero-width characters from the old site split words in printed PDFs ("neboj\u200d\u200dte")
const visible = (t = '') => t.replace(/[\u200b-\u200d\u2060\ufeff]/g, '');
type Text = { content: string; capo: number; capoAlt: number | string | null };
type Book = { id: number; name: string; description: string; chapters: { songs: (SongListItem & { key: string | null })[] }[] };

/** A songbook as it goes to paper: each song once, in the songbook's order, with its text and chords in the songbook's key. */
export function sheetsOf(book: Book, text: Map<number, Text>) {
	const order = unique(book.chapters.flatMap((c) => c.songs));
	return { id: book.id, name: book.name, description: book.description, private: order.some((s) => !s.public),
		songs: order.map((s) => {
			// the steps as the song page reads them, from the text as it is stored
			const t = text.get(s.id), raw = t?.content ?? '';
			const steps = s.key ? stepsTo(raw, s.key) : null;
			return { id: s.id, title: s.title, artist: s.artist, content: visible(steps ? transposeContent(raw, steps) : raw), lyrics: visible(lyricsOf(raw)), capo: t?.capo ?? 0, capoAlt: t?.capoAlt ?? null };
		}) };
}

// made once: a search keeps the words of the songs it was given (lib/search.ts)
const indexes = new WeakMap<Songbook, Searched[]>();
export function libraryOf(s: Songbook, url: URL) {
	let songs = indexes.get(s);
	if (!songs) indexes.set(s, (songs = s.songs.map((x) => ({ ...listed(x), content: x.content }))));
	return searchOffline({ songs, categories: s.frame.categories, facets: s.frame.facets }, url);
}
/** /search.json: every song with its words, for the songbook editor. */
export const searchOf = (s: Songbook): SearchIndex => ({ songs: s.songs.map((x) => ({ ...listed(x), lyrics: lyricsOf(x.content) })), categories: s.frame.categories, facets: s.frame.facets });

export const SONG = /^\/(chords|lyrics|notes)\/song\/(\d+)$/;
export const LIBRARY = /^\/(chords|lyrics|notes)$/;
export const BOOK = /^\/manager\/(\d+)$/;
export const PRINT = /^\/manager\/(\d+)\/tlac$/;

export type Uses = { params?: string[]; search_params?: string[] };
/** The data of the page at this address and what of the address it depends on; null when the phone cannot make it. */
export function pageOf(s: Songbook, me: Me | null, url: URL): { data: object | null; uses?: Uses } | null {
	const path = url.pathname;
	// the server sends such a visitor on to the words (hooks.server.ts)
	if (SITE.hostTexty && !me && !/^\/(lyrics|nastavenia)(\/|$)/.test(path)) return null;
	if (LIBRARY.test(path)) return { data: null }; // the library's own load asks for /library.json
	const song = SONG.exec(path);
	if (song) {
		const id = Number(song[2]), x = s.byId.get(id);
		if (!x) return null;
		const { sources, hodiSa, notes, ...own } = x;
		const edits = (list: number[], what: number) => !!me && (me.admin || list.includes(what));
		const book = Number(url.searchParams.get('spevnik')) ? bookOf(s, Number(url.searchParams.get('spevnik')))?.book : null;
		const list: SongList | null = book ? bookList(book, edits(me?.books ?? [], book.id)) : null;
		const whole: SongList = { q: '', songs: s.songs.map(({ id, title, artist }) => ({ id, title, artist })) };
		const inBook = neighbours(list, id);
		return {
			data: { song: { ...own, lyrics: lyricsOf(own.content) }, sources, hodiSa, notes, myPart: me?.part ?? defaultPart([]), editable: edits(me?.songs ?? [], id), signedIn: !!me, list: inBook ? list : null, around: inBook ?? neighbours(whole, id) },
			uses: { params: ['id'], search_params: ['spevnik'] }
		};
	}
	if (path === '/manager') return { data: s.frame.manager };
	const b = BOOK.exec(path);
	if (b) {
		const x = bookOf(s, Number(b[1]));
		return x && { data: { book: x.book, kam: x.kam, editable: !!me && (me.admin || me.books.includes(x.book.id)), program: x.program }, uses: { params: ['id'] } };
	}
	const p = PRINT.exec(path);
	if (p) {
		const x = bookOf(s, Number(p[1]));
		if (!x) return null;
		const polozky = x.program?.polozky ?? null;
		return { data: { book: sheetsOf(x.book, s.byId), polozky, chords: url.searchParams.get('mod') === 'chords', lenPiesne: url.searchParams.get('co') === 'piesne', keep: !!polozky || url.searchParams.get('poradie') === 'spevnik' }, uses: { params: ['id'], search_params: ['mod', 'poradie', 'co'] } };
	}
	if (path === '/nastavenia') {
		const od = url.searchParams.get('od') ?? undefined, preview = s.frame.preview === null ? undefined : s.byId.get(s.frame.preview);
		return { data: { hide: [], preview: preview ? listed(preview) : null, mode: isMode(od) ? od : FIRST }, uses: { search_params: ['od'] } };
	}
	return null;
}


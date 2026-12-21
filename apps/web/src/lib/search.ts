// Library search shared by the server and the phone. The server asks SQLite (songs_fts); without a signal the phone
// runs searchOffline over its kept copy of the songbook, so both have to read the words and filters the same way.
import type { LibraryPage, SearchIndex, Segment } from './server/songs.ts';
import { tempoBand } from './notes/tempo.ts';

// search ignores case and diacritics, the same way FTS5's unicode61 tokenizer does
export const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
export const termsOf = (q: string) => fold(q).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** The first lyrics line that holds every term, split into plain and matched words. */
export function matchedLine(lyrics: string, terms: string[]): Segment[] | null {
	const lines = lyrics.split('\n').map((l) => l.replace(/®:?/g, '').trim()).filter(Boolean);
	const line = lines.find((l) => terms.every((t) => fold(l).includes(t))) ?? lines.find((l) => terms.some((t) => fold(l).includes(t)));
	if (!line) return null;
	return line.split(/(\s+)/).map((t) => ({ t, hit: /\S/.test(t) && terms.some((term) => fold(t).replace(/[^\p{L}\p{N}]/gu, '').startsWith(term)) }));
}

/** What the library is narrowed to besides the search words: one category, tag, difficulty, instrument, tempo band. */
export type Filter = { category?: string; tag: string; difficulty: string; instrument: string; tempo: string };
export const NO_FILTER: Filter = { category: '', tag: '', difficulty: '', instrument: '', tempo: '' };
export const filterOf = (p: URLSearchParams): Filter => ({
	category: p.get('kategoria') ?? '', tag: p.get('tag') ?? '', difficulty: p.get('obtiaznost') ?? '', instrument: p.get('nastroj') ?? '', tempo: p.get('tempo') ?? ''
});

type Indexed = SearchIndex['songs'][number];
const wordsOf = new WeakMap<Indexed, string[]>();
function words(s: Indexed) {
	let w = wordsOf.get(s);
	if (!w) wordsOf.set(s, (w = termsOf(`${s.title}\n${s.artist ?? ''}\n${s.lyrics}`)));
	return w;
}

/**
 * The library page worked out from the kept songbook, as the server would answer it: every word has to start a word
 * of the title, artist or lyrics (FTS5 "word"*), filters narrow, most opened first (the index comes in that order).
 */
export function searchOffline(index: SearchIndex, url: URL): LibraryPage {
	const q = url.searchParams.get('q')?.trim() ?? '';
	const filter = filterOf(url.searchParams);
	const terms = termsOf(q);
	const found = index.songs.filter((s) =>
		terms.every((t) => words(s).some((w) => w.startsWith(t)))
		&& (!filter.category || s.category === filter.category)
		&& (!filter.tag || s.tags.some((t) => t.name === filter.tag))
		&& (!filter.difficulty || s.difficulty === filter.difficulty)
		&& (!filter.instrument || s.instruments.includes(filter.instrument))
		&& (!filter.tempo || (!!s.tempo && tempoBand(s.tempo).id === filter.tempo)));
	return {
		q, filter, search: url.search, total: found.length,
		songs: found.map(({ lyrics, ...s }) => ({ ...s, line: terms.length ? matchedLine(lyrics, terms) : null })),
		order: found.map(({ id, title, artist }) => ({ id, title, artist })),
		categories: index.categories, facets: index.facets
	};
}

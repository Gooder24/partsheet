// Library search shared by the server and the phone. The server asks SQLite (songs_fts); a phone with the songbook
// runs searchOffline over its copy of the songbook, so both have to read the words and filters the same way.
import { lyricsOf } from '@partsheet/engine';
import type { LibraryPage, Segment, SongListItem } from './server/songs.ts';
import { tempoBand } from './notes/tempo.ts';
import { ORD, type Ord } from './program/typy.ts';
import { SITE } from './web.ts';

// search ignores case and diacritics, the same way FTS5's unicode61 tokenizer does
export const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
// (these vowels and tones of New Tai Lue and Vedic are letters only in newer Unicode; the tokenizer still ends a word at them)
export const termsOf = (q: string) => fold(q).split(/[^\p{L}\p{N}]+|[\u19b0-\u19c0\u19c8\u19c9\u1cf2\u1cf3]+/u).filter(Boolean);

/** The first lyrics line that holds every term, split into plain and matched words. */
export function matchedLine(lyrics: string, terms: string[]): Segment[] | null {
	const lines = lyrics.split('\n').map((l) => l.replace(/®:?/g, '').trim()).filter(Boolean);
	const line = lines.find((l) => terms.every((t) => fold(l).includes(t))) ?? lines.find((l) => terms.some((t) => fold(l).includes(t)));
	if (!line) return null;
	return line.split(/(\s+)/).map((t) => ({ t, hit: /\S/.test(t) && terms.some((term) => fold(t).replace(/[^\p{L}\p{N}]/gu, '').startsWith(term)) }));
}

/** What the library is narrowed to besides the search words: one category, tag, difficulty, instrument, tempo band. */
export type Filter = { druh?: string; category?: string; tag: string; difficulty: string; instrument: string; tempo: string };
export const NO_FILTER: Filter = { druh: '', category: '', tag: '', difficulty: '', instrument: '', tempo: '' };
export const filterOf = (p: URLSearchParams): Filter => ({
	druh: p.get('druh') ?? '', category: p.get('kategoria') ?? '', tag: p.get('tag') ?? '', difficulty: p.get('obtiaznost') ?? '', instrument: p.get('nastroj') ?? '', tempo: p.get('tempo') ?? ''
});

/** The two lists of the library: ordinary songs, and the liturgical ones (the parts of the Ordinary). */
export type DruhPiesne = 'piesne' | 'liturgicke';
const PORADIE_ORD = Object.keys(ORD) as Ord[];
/** Splits what was found into the two lists and gives the one asked for, with how many each has. Without a choice it is
 *  the ordinary songs, or the liturgical ones when only those were found. The liturgical go by the order of the Mass. */
export function rozdel<T extends { ord?: Ord }>(found: T[], druh = ''): { druh: DruhPiesne | null; pocty: Record<DruhPiesne, number> | null; songs: T[] } {
	if (!SITE.duchovne) return { druh: null, pocty: null, songs: found };
	const liturgicke = found.filter((s) => s.ord), piesne = found.filter((s) => !s.ord);
	const ktore: DruhPiesne = druh === 'piesne' || druh === 'liturgicke' ? druh : !piesne.length && liturgicke.length ? 'liturgicke' : 'piesne';
	return { druh: ktore, pocty: { piesne: piesne.length, liturgicke: liturgicke.length },
		songs: ktore === 'piesne' ? piesne : liturgicke.sort((a, b) => PORADIE_ORD.indexOf(a.ord!) - PORADIE_ORD.indexOf(b.ord!)) };
}

export type Searched = SongListItem & { content: string };
const wordsOf = new WeakMap<Searched, string[]>();
function words(s: Searched) {
	let w = wordsOf.get(s);
	if (!w) wordsOf.set(s, (w = termsOf(`${s.title}\n${s.artist ?? ''}\n${lyricsOf(s.content)}`)));
	return w;
}

/**
 * The library page worked out from the kept songbook, as the server would answer it: every word has to start a word
 * of the title, artist or lyrics (FTS5 "word"*), filters narrow, most opened first (the index comes in that order).
 */
export function searchOffline(index: { songs: Searched[] } & Pick<LibraryPage, 'categories' | 'facets'>, url: URL): LibraryPage {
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
	const { druh, pocty, songs } = rozdel(found, filter.druh);
	return {
		q, filter, search: url.search, total: songs.length, druh, pocty,
		songs: songs.map(({ content, ...s }) => ({ ...s, line: terms.length ? matchedLine(lyricsOf(content), terms) : null })),
		categories: index.categories, facets: index.facets
	};
}

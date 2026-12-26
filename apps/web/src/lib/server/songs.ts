import { lyricsOf } from '@partsheet/engine';
import { all, one } from './db.ts';
import type { ListedSong } from '#lib/songList.ts';
import { termsOf, matchedLine, filterOf, NO_FILTER, rozdel, type Filter } from '#lib/search.ts';
import { TEMPOS, tempoBand, tempoRange } from '#lib/notes/tempo.ts';
import { tempos } from './songNotes.ts';
import { programy } from './programStore.ts';
import { SITE } from '#lib/web.ts';
import { PRACOVNE } from '#lib/kontrola.ts';
import { PORADIE, SKUPINY, znacky, type Ord } from '#lib/program/typy.ts';
import { zaradenia } from './zaradenie.ts';

export { filterOf, NO_FILTER, type Filter };

export type Difficulty = 'easy' | 'normal' | 'hard';
export type Tag = { name: string; color: string | null };
export type Segment = { t: string; hit: boolean };
/** Who is looking: a private song is seen only by the one who added it and by an admin, a Dark one by anyone signed in. */
export type Viewer = { id: number; admin: boolean } | null;
// the id comes from the users table, a number, so it can stand in the SQL itself
const seenBy = (v: Viewer) => (v?.admin ? '1 = 1' : v ? `(s.public = 1 OR s.owner_id = ${Math.trunc(Number(v.id))})` : '(s.public = 1 AND s.dark = 0)');
export type SongListItem = {
	id: number;
	title: string;
	artist: string | null;
	category: string | null;
	public: boolean;
	nsfw: boolean;
	needsReview: boolean;
	/** only for someone signed in */
	dark?: true;
	difficulty: Difficulty | null;
	views: number;
	/** on a site of Christian songs where it fits (lib/program/typy.ts znacky), elsewhere its tags */
	tags: Tag[];
	/** the part of the Ordinary a liturgical song is */
	ord?: Ord;
	instruments: string[];
	/** beats a minute from the song's notes (Q:), null without notes or tempo */
	tempo: number | null;
	line: Segment[] | null;
};

function decorate(rows: Record<string, unknown>[], terms: string[]): SongListItem[] {
	if (!rows.length) return [];
	const ids = rows.map((r) => Number(r.id));
	const marks = ids.map(() => '?').join(',');
	const tags = Map.groupBy(all<{ song_id: number; name: string; color: string | null }>(
		`SELECT st.song_id, t.name, g.color FROM song_tags st JOIN tags t ON t.id = st.tag_id LEFT JOIN tag_groups g ON g.id = t.group_id
		 WHERE st.song_id IN (${marks}) ORDER BY g.position IS NULL, g.position, t.name`, ...ids), (r) => r.song_id);
	const kam = SITE.duchovne ? zaradenia(ids) : null;
	const bpm = tempos();
	const instr = Map.groupBy(all<{ song_id: number; name: string }>(
		`SELECT si.song_id, i.name FROM song_instruments si JOIN instruments i ON i.id = si.instrument_id WHERE si.song_id IN (${marks}) ORDER BY i.id`, ...ids), (r) => r.song_id);
	return rows.map((r) => ({
		id: Number(r.id),
		title: String(r.title),
		artist: (r.artist as string | null) ?? null,
		category: (r.category as string | null) ?? null,
		public: !!r.public,
		nsfw: !!r.nsfw,
		needsReview: !!r.needs_review,
		...(r.dark ? { dark: true as const } : {}),
		difficulty: (r.difficulty as Difficulty | null) ?? null,
		views: Number(r.views),
		...(kam?.get(Number(r.id))?.ord ? { ord: kam.get(Number(r.id))!.ord! } : {}),
		// of the old tags only the ones that say what is still to be done show beside the sorting
		tags: [...(kam?.has(Number(r.id)) ? znacky(kam.get(Number(r.id))!) : []), ...(tags.get(Number(r.id)) ?? []).filter((t) => !kam || PRACOVNE.includes(t.name))].map(({ name, color }) => ({ name, color })),
		instruments: (instr.get(Number(r.id)) ?? []).map((i) => i.name),
		tempo: bpm.get(Number(r.id)) ?? null,
		line: terms.length ? matchedLine(lyricsOf(String(r.content)), terms) : null
	}));
}

// the text of a song only where its words are needed: the list without a search shows none
const listOf = (more = '') => `SELECT s.id, s.title, s.artist, c.name AS category, s.public, s.nsfw, s.needs_review, s.dark, s.difficulty, s.views${more}
	FROM songs s LEFT JOIN categories c ON c.id = s.category_id`;
const LIST = listOf(), TEXTS = listOf(', s.content');

// id breaks ties so the list, Predošlá and Ďalšia always agree on the order
const ORDER = 'ORDER BY s.views DESC, s.id';

const matchOf = (terms: string[]) => terms.map((t) => `"${t}"*`).join(' ');

/** Songs by id as list items, in no particular order; ids without a song are left out. */
export function decorateIds(ids: number[], viewer: Viewer): SongListItem[] {
	if (!ids.length) return [];
	return decorate(all(`${LIST} WHERE s.id IN (${ids.map(() => '?').join(',')}) AND ${seenBy(viewer)}`, ...ids), []);
}

const seenIds = (viewer: Viewer) => all<{ id: number }>(`SELECT s.id FROM songs s WHERE ${seenBy(viewer)}`).map((r) => r.id);

/** The FROM tail and its parameters for a search and filter. */
function narrowed(q: string, f: Filter, viewer: Viewer) {
	const terms = termsOf(q);
	const where: string[] = [seenBy(viewer)];
	const params: string[] = [];
	if (terms.length) { where.push('songs_fts MATCH ?'); params.push(matchOf(terms)); }
	if (f.category) { where.push('s.category_id IN (SELECT id FROM categories WHERE name = ?)'); params.push(f.category); }
	if (f.tag && SITE.duchovne && !PRACOVNE.includes(f.tag)) {
		const ids = [...zaradenia(seenIds(viewer))].filter(([, z]) => znacky(z).some((t) => t.name === f.tag)).map(([id]) => Math.trunc(id));
		where.push(`s.id IN (${ids.join(',') || 'NULL'})`);
	} else if (f.tag) { where.push('s.id IN (SELECT st.song_id FROM song_tags st JOIN tags t ON t.id = st.tag_id WHERE t.name = ?)'); params.push(f.tag); }
	if (f.difficulty) { where.push('s.difficulty = ?'); params.push(f.difficulty); }
	if (f.instrument) {
		where.push('s.id IN (SELECT si.song_id FROM song_instruments si JOIN instruments i ON i.id = si.instrument_id WHERE i.name = ?)');
		params.push(f.instrument);
	}
	if (f.tempo) {
		const ids = [...tempos()].filter(([, bpm]) => tempoBand(bpm).id === f.tempo).map(([id]) => Math.trunc(id));
		where.push(`s.id IN (${ids.join(',') || 'NULL'})`);
	}
	const sql = `${terms.length ? 'JOIN songs_fts f ON f.rowid = s.id' : ''} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ${ORDER}`;
	return { terms, sql, params };
}

/** The whole list in its order, title only: what Predošlá, Ďalšia and swipe walk through. */
export const libraryOrder = (viewer: Viewer) => all<ListedSong>(`SELECT s.id, s.title, s.artist FROM songs s WHERE ${seenBy(viewer)} ${ORDER}`);

/** The library: with a query it searches titles, artists and lyrics, most opened first; filters narrow it. */
export function library(viewer: Viewer, q: string, f = NO_FILTER) {
	const n = narrowed(q, f, viewer);
	const rows = all(`${n.terms.length ? TEXTS : LIST} ${n.sql}`, ...n.params);
	const { druh, pocty, songs } = rozdel(decorate(rows, n.terms), f.druh);
	return { total: songs.length, songs, druh, pocty };
}

/** Every tag, difficulty and instrument with its number of songs, for the filters beside the library. */
export function facets(viewer: Viewer) {
	const seen = seenBy(viewer);
	const groups = SITE.duchovne ? skupinyZaradenia(viewer) : skupinyTagov(seen);
	return {
		tags: groups,
		difficulties: all<{ name: Difficulty; n: number }>(
			`SELECT s.difficulty AS name, count(*) AS n FROM songs s WHERE s.difficulty IS NOT NULL AND ${seen} GROUP BY 1
			 ORDER BY CASE difficulty WHEN 'easy' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END`),
		instruments: all<{ name: string; n: number }>(
			`SELECT i.name, count(*) AS n FROM song_instruments si JOIN instruments i ON i.id = si.instrument_id JOIN songs s ON s.id = si.song_id
			 WHERE ${seen} GROUP BY i.id ORDER BY n DESC`),
		tempos: temposCount(viewer)
	};
}

type Skupina = { name: string; tags: { name: string; color: string | null; n: number }[] };
/** The marks of the sorting by group: the parts of the Mass in its order, the themes by how many songs have them. */
function skupinyZaradenia(viewer: Viewer): Skupina[] {
	const pocty = new Map<string, { group: string; color: string; n: number }>();
	for (const z of zaradenia(seenIds(viewer)).values()) for (const t of znacky(z)) {
		const p = pocty.get(t.name) ?? { group: t.group, color: t.color, n: 0 };
		pocty.set(t.name, { ...p, n: p.n + 1 });
	}
	return SKUPINY.map(({ name }) => ({ name, tags: [...pocty].filter(([, p]) => p.group === name).map(([name, { color, n }]) => ({ name, color, n }))
		.sort((a, b) => PORADIE.indexOf(a.name) - PORADIE.indexOf(b.name) || b.n - a.n || a.name.localeCompare(b.name, 'sk')) })).filter((g) => g.tags.length);
}

function skupinyTagov(seen: string): Skupina[] {
	const tags = all<{ name: string; color: string | null; grp: string | null; n: number }>(
		`SELECT t.name, g.color, g.name AS grp, count(*) AS n FROM song_tags st JOIN tags t ON t.id = st.tag_id
		 JOIN songs s ON s.id = st.song_id LEFT JOIN tag_groups g ON g.id = t.group_id WHERE ${seen} GROUP BY t.id ORDER BY g.position IS NULL, g.position, n DESC, t.name`);
	const groups: Skupina[] = [];
	for (const t of tags) {
		const name = t.grp ?? 'Ostatné';
		if (groups.at(-1)?.name !== name) groups.push({ name, tags: [] });
		groups.at(-1)!.tags.push({ name: t.name, color: t.color, n: t.n });
	}
	return groups;
}

/** The tempo bands that some song's notes fall in, slow to fast, with how many songs. */
function temposCount(viewer: Viewer) {
	const bpm = tempos();
	const seen = new Set(bpm.size ? all<{ id: number }>(`SELECT s.id FROM songs s WHERE s.id IN (${[...bpm.keys()].map(Math.trunc).join(',')}) AND ${seenBy(viewer)}`).map((r) => r.id) : []);
	return TEMPOS.map((t) => ({ name: t.id, label: t.label, range: tempoRange(t), n: [...bpm].filter(([id, b]) => seen.has(id) && tempoBand(b) === t).length }))
		.filter((t) => t.n);
}

export function categories(viewer: Viewer) {
	return all<{ name: string; n: number }>(
		`SELECT c.name, count(s.id) AS n FROM categories c LEFT JOIN songs s ON s.category_id = c.id AND ${seenBy(viewer)} GROUP BY c.id HAVING n > 0 ORDER BY n DESC`);
}

const FULL = listOf(', s.content, s.capo, s.capo_alt, s.youtube, s.created, s.modified, s.original_url, s.original_title, s.original_artist, s.chord_checks, u.name AS owner');

/** What only a song with an original has: the original of a parody, and the lines whose chords the import took from it and
 *  someone has to check (for those who see the chords). */
const parody = (r: Record<string, unknown>, chords: boolean): { original?: string; originalTitle?: string; originalArtist?: string; chordChecks?: string[] } => ({
	...(r.original_url ? { original: String(r.original_url) } : {}), ...(r.original_title ? { originalTitle: String(r.original_title) } : {}),
	...(r.original_artist ? { originalArtist: String(r.original_artist) } : {}), ...(chords && r.chord_checks ? { chordChecks: JSON.parse(String(r.chord_checks)) as string[] } : {})
});

/** Whole songs as their page shows them: these ids, or without any every song this viewer sees, most opened first.
 *  chords: a visitor of a site that shows them only words gets the words alone, so the chords are not in the page's data either. */
export function songs(viewer: Viewer, ids?: number[], chords = !!viewer || !SITE.hostTexty) {
	if (ids && !ids.length) return [];
	const rows = all(`${FULL} LEFT JOIN users u ON u.id = s.owner_id WHERE ${seenBy(viewer)} ${ids ? `AND s.id IN (${ids.map(Math.trunc).join(',')})` : ''} ${ORDER}`);
	// the old songbooks list their songs as "chapter-id," in one text column
	// programmes of Masses are songbooks too, one a week: they would bury the real ones
	const programmes = programy();
	const books = new Map<number, string[]>();
	for (const b of all<{ id: number; name: string; songs: string }>('SELECT id, name, songs FROM songbooks WHERE public = 1 ORDER BY name')) {
		if (programmes.has(b.id)) continue;
		for (const id of new Set([...b.songs.matchAll(/-(\d+)(?=,|$)/g)].map((m) => Number(m[1])))) books.set(id, [...(books.get(id) ?? []), b.name]);
	}
	return decorate(rows, []).map((item, i) => {
		const r = rows[i];
		const lyrics = lyricsOf(String(r.content));
		return { ...item, content: chords ? String(r.content) : lyrics, lyrics, capo: Number(r.capo), youtube: r.youtube as string | null,
			created: String(r.created), modified: String(r.modified), owner: (r.owner as string | null) ?? null,
			capoAlt: (r.capo_alt as string | null) ?? null, songbooks: books.get(item.id) ?? [], ...parody(r, chords) };
	});
}

export const song = (id: number, viewer: Viewer) => songs(viewer, [id])[0] ?? null;

/** Whether someone sees a song others do not: then their library and search are not kept in the phone. */
export function seesPrivate(viewer: Viewer) {
	return !!viewer && !!one(`SELECT 1 FROM songs s WHERE (s.public = 0 OR s.dark = 1) AND ${seenBy(viewer)} LIMIT 1`);
}

/** Whether any of these songs is private or Dark. */
export function anyPrivate(ids: number[]) {
	return !!ids.length && !!one(`SELECT 1 FROM songs WHERE (public = 0 OR dark = 1) AND id IN (${ids.map(Math.trunc).join(',')}) LIMIT 1`);
}

/** The library page for an address: songs found by q and narrowed by the filters, with what the side panel lists. */
export function libraryPage(url: URL, viewer: Viewer) {
	const q = url.searchParams.get('q')?.trim() ?? '';
	const filter = filterOf(url.searchParams);
	return { q, filter, search: url.search, ...library(viewer, q, filter), categories: categories(viewer), facets: facets(viewer) };
}
export type LibraryPage = ReturnType<typeof libraryPage>;

/** Every song with its lyrics, most opened first, and the side panel. */
export function searchIndex(viewer: Viewer) {
	const rows = all(`${TEXTS} WHERE ${seenBy(viewer)} ${ORDER}`);
	const songs = decorate(rows, []).map((s, i) => ({ ...s, lyrics: lyricsOf(String(rows[i].content)) }));
	return { songs, categories: categories(viewer), facets: facets(viewer) };
}
export type SearchIndex = ReturnType<typeof searchIndex>;

/** The song Nastavenia shows as the example card: the most opened public one that has every part a card can hide. */
export function previewSong(): SongListItem | null {
	const rows = all(`${LIST} WHERE ${seenBy(null)} AND s.artist IS NOT NULL AND s.difficulty IS NOT NULL AND s.category_id IS NOT NULL
		${SITE.duchovne ? '' : 'AND EXISTS (SELECT 1 FROM song_tags st WHERE st.song_id = s.id)'} AND EXISTS (SELECT 1 FROM song_instruments si WHERE si.song_id = s.id)
		${ORDER} LIMIT 1`);
	return decorate(rows, [])[0] ?? null;
}

import { all, one } from './db.ts';
import type { ListedSong } from '#lib/songList.ts';
import { termsOf, matchedLine, filterOf, NO_FILTER, type Filter } from '#lib/search.ts';
import { TEMPOS, tempoBand, tempoRange } from '#lib/notes/tempo.ts';
import { tempos } from './songNotes.ts';

export { filterOf, NO_FILTER, type Filter };

export type Difficulty = 'easy' | 'normal' | 'hard';
export type Tag = { name: string; color: string | null };
export type Segment = { t: string; hit: boolean };
/** Who is looking: a private song is seen only by the one who added it and by an admin. */
export type Viewer = { id: number; admin: boolean } | null;
// the id comes from the users table, a number, so it can stand in the SQL itself
// Dvorište: a Dark song is for someone signed in, never for a visitor
const seenBy = (v: Viewer) => (v?.admin ? '1 = 1' : v ? `(s.public = 1 OR s.owner_id = ${Math.trunc(Number(v.id))})` : '(s.public = 1 AND s.dark = 0)');
export type SongListItem = {
	id: number;
	title: string;
	artist: string | null;
	category: string | null;
	public: boolean;
	nsfw: boolean;
	needsReview: boolean;
	/** Dvorište: only for someone signed in */
	dark: boolean;
	difficulty: Difficulty | null;
	views: number;
	tags: Tag[];
	instruments: string[];
	/** beats a minute from the song's notes (Q:), null without notes or tempo */
	tempo: number | null;
	line: Segment[] | null;
};

function groupBy<T extends { song_id: number }>(rows: T[]) {
	const by = new Map<number, T[]>();
	for (const r of rows) by.set(r.song_id, [...(by.get(r.song_id) ?? []), r]);
	return by;
}

function decorate(rows: Record<string, unknown>[], terms: string[]): SongListItem[] {
	if (!rows.length) return [];
	const ids = rows.map((r) => Number(r.id));
	const marks = ids.map(() => '?').join(',');
	const tags = groupBy(all<{ song_id: number; name: string; color: string | null }>(
		`SELECT st.song_id, t.name, g.color FROM song_tags st JOIN tags t ON t.id = st.tag_id LEFT JOIN tag_groups g ON g.id = t.group_id
		 WHERE st.song_id IN (${marks}) ORDER BY g.position IS NULL, g.position, t.name`, ...ids));
	const bpm = tempos();
	const instr = groupBy(all<{ song_id: number; name: string }>(
		`SELECT si.song_id, i.name FROM song_instruments si JOIN instruments i ON i.id = si.instrument_id WHERE si.song_id IN (${marks}) ORDER BY i.id`, ...ids));
	return rows.map((r) => ({
		id: Number(r.id),
		title: String(r.title),
		artist: (r.artist as string | null) ?? null,
		category: (r.category as string | null) ?? null,
		public: !!r.public,
		nsfw: !!r.nsfw,
		needsReview: !!r.needs_review,
		dark: !!r.dark,
		difficulty: (r.difficulty as Difficulty | null) ?? null,
		views: Number(r.views),
		tags: (tags.get(Number(r.id)) ?? []).map(({ name, color }) => ({ name, color })),
		instruments: (instr.get(Number(r.id)) ?? []).map((i) => i.name),
		tempo: bpm.get(Number(r.id)) ?? null,
		line: terms.length ? matchedLine(String(r.lyrics), terms) : null
	}));
}

const LIST = `SELECT s.id, s.title, s.artist, c.name AS category, s.public, s.nsfw, s.needs_review, s.dark, s.difficulty, s.views, s.lyrics
	FROM songs s LEFT JOIN categories c ON c.id = s.category_id`;

// id breaks ties so the list, Predošlá and Ďalšia always agree on the order
const ORDER = 'ORDER BY s.views DESC, s.id';

const matchOf = (terms: string[]) => terms.map((t) => `"${t}"*`).join(' ');

/** Songs by id as list items, in no particular order; ids without a song are left out. */
export function decorateIds(ids: number[], viewer: Viewer): SongListItem[] {
	if (!ids.length) return [];
	return decorate(all(`${LIST} WHERE s.id IN (${ids.map(() => '?').join(',')}) AND ${seenBy(viewer)}`, ...ids), []);
}

/** The FROM tail and its parameters for a search and filter, used by both the list and its order. */
function narrowed(q: string, f: Filter, viewer: Viewer) {
	const terms = termsOf(q);
	const where: string[] = [seenBy(viewer)];
	const params: string[] = [];
	if (terms.length) { where.push('songs_fts MATCH ?'); params.push(matchOf(terms)); }
	if (f.tag) { where.push('s.id IN (SELECT st.song_id FROM song_tags st JOIN tags t ON t.id = st.tag_id WHERE t.name = ?)'); params.push(f.tag); }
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
export function libraryOrder(viewer: Viewer, q = '', f = NO_FILTER): ListedSong[] {
	const n = narrowed(q, f, viewer);
	return all<ListedSong>(`SELECT s.id, s.title, s.artist FROM songs s ${n.sql}`, ...n.params);
}

/** The library: with a query it searches titles, artists and lyrics, most opened first; filters narrow it. */
export function library(viewer: Viewer, q: string, f = NO_FILTER) {
	const n = narrowed(q, f, viewer);
	const rows = all(`${LIST} ${n.sql}`, ...n.params);
	return { total: rows.length, songs: decorate(rows, n.terms) };
}

/** Every tag, difficulty and instrument with its number of songs, for the filters beside the library. */
export function facets(viewer: Viewer) {
	const seen = seenBy(viewer);
	const tags = all<{ name: string; color: string | null; grp: string | null; n: number }>(
		`SELECT t.name, g.color, g.name AS grp, count(*) AS n FROM song_tags st JOIN tags t ON t.id = st.tag_id
		 JOIN songs s ON s.id = st.song_id LEFT JOIN tag_groups g ON g.id = t.group_id WHERE ${seen} GROUP BY t.id ORDER BY g.position IS NULL, g.position, n DESC, t.name`);
	const groups: { name: string; tags: { name: string; color: string | null; n: number }[] }[] = [];
	for (const t of tags) {
		const name = t.grp ?? 'Ostatné';
		if (groups.at(-1)?.name !== name) groups.push({ name, tags: [] });
		groups.at(-1)!.tags.push({ name: t.name, color: t.color, n: t.n });
	}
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

export function song(id: number, viewer: Viewer) {
	const r = one(`${LIST.replace('s.lyrics', 's.lyrics, s.content, s.capo, s.capo_alt, s.youtube, s.created, s.modified, s.original_url, s.original_title, s.original_artist, s.chord_checks, u.name AS owner')}
		LEFT JOIN users u ON u.id = s.owner_id WHERE s.id = ? AND ${seenBy(viewer)}`, id);
	if (!r) return null;
	const [item] = decorate([r], []);
	// Dvorište: the chords are for someone signed in; a visitor gets the words alone, so they are not in the page's data either
	return { ...item, content: String(viewer ? r.content : r.lyrics), lyrics: String(r.lyrics), capo: Number(r.capo), youtube: r.youtube as string | null,
		created: String(r.created), modified: String(r.modified), owner: (r.owner as string | null) ?? null,
		capoAlt: (r.capo_alt as string | null) ?? null,
		// the parody's original on spevnik.mustangy.sk, for the button that opens it
		original: (r.original_url as string | null) ?? null,
		originalTitle: (r.original_title as string | null) ?? null,
		originalArtist: (r.original_artist as string | null) ?? null,
		// the lines the import's chords need checked, for someone signed in (they see the chords)
		chordChecks: viewer && r.chord_checks ? (JSON.parse(String(r.chord_checks)) as string[]) : null,
		// the old songbooks list their songs as "chapter-id," in one text column; the id goes in as text, a number would join as "497.0"
		songbooks: all<{ name: string }>(
			"SELECT name FROM songbooks WHERE public = 1 AND ',' || songs || ',' LIKE '%-' || ? || ',%' ORDER BY name", String(id)).map((b) => b.name) };
}

/** Every song id with its last change, for the phone's offline copy. */
/** Whether someone sees a song others do not: then their library and search are not kept in the phone. */
export function seesPrivate(viewer: Viewer) {
	return !!viewer && !!one(`SELECT 1 FROM songs s WHERE (s.public = 0 OR s.dark = 1) AND ${seenBy(viewer)} LIMIT 1`);
}

/** Whether any of these songs is private. */
export function anyPrivate(ids: number[]) {
	return !!ids.length && !!one(`SELECT 1 FROM songs WHERE (public = 0 OR dark = 1) AND id IN (${ids.map(Math.trunc).join(',')}) LIMIT 1`);
}

export function offlineList(viewer: Viewer) {
	return all<{ id: number; modified: string }>(`SELECT s.id, s.modified FROM songs s WHERE ${seenBy(viewer)} ORDER BY s.id`).map((r) => [r.id, r.modified] as const);
}

/** The library page for an address: songs found by q and narrowed by the filters, with what the side panel lists. */
export function libraryPage(url: URL, viewer: Viewer) {
	const q = url.searchParams.get('q')?.trim() ?? '';
	const filter = filterOf(url.searchParams);
	return { q, filter, search: url.search, ...library(viewer, q, filter), order: libraryOrder(viewer, q, filter), categories: categories(viewer), facets: facets(viewer) };
}
export type LibraryPage = ReturnType<typeof libraryPage>;

/** Every song with its lyrics, most opened first, and the side panel: what the phone searches without a signal. */
export function searchIndex(viewer: Viewer) {
	const rows = all(`${LIST} WHERE ${seenBy(viewer)} ${ORDER}`);
	const songs = decorate(rows, []).map((s, i) => ({ ...s, lyrics: String(rows[i].lyrics) }));
	return { songs, categories: categories(viewer), facets: facets(viewer) };
}
export type SearchIndex = ReturnType<typeof searchIndex>;

/** The song Nastavenia shows as the example card: the most opened public one that has every part a card can hide. */
export function previewSong(): SongListItem | null {
	const rows = all(`${LIST} WHERE s.public = 1 AND s.artist IS NOT NULL AND s.difficulty IS NOT NULL AND s.category_id IS NOT NULL
		AND EXISTS (SELECT 1 FROM song_tags st WHERE st.song_id = s.id) AND EXISTS (SELECT 1 FROM song_instruments si WHERE si.song_id = s.id)
		${ORDER} LIMIT 1`);
	return decorate(rows, [])[0] ?? null;
}

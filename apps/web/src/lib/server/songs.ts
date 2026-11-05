import { all, one } from './db.ts';

export type Difficulty = 'easy' | 'normal' | 'hard';
export type Tag = { name: string; color: string | null };
export type Segment = { t: string; hit: boolean };
export type SongListItem = {
	id: number;
	title: string;
	artist: string | null;
	category: string | null;
	public: boolean;
	nsfw: boolean;
	needsReview: boolean;
	difficulty: Difficulty | null;
	views: number;
	tags: Tag[];
	instruments: string[];
	line: Segment[] | null;
};

// search ignores case and diacritics, the same way FTS5's unicode61 tokenizer does
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const termsOf = (q: string) => fold(q).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** The first lyrics line that holds every term, split into plain and matched words. */
function matchedLine(lyrics: string, terms: string[]): Segment[] | null {
	const lines = lyrics.split('\n').map((l) => l.replace(/®:?/g, '').trim()).filter(Boolean);
	const line = lines.find((l) => terms.every((t) => fold(l).includes(t))) ?? lines.find((l) => terms.some((t) => fold(l).includes(t)));
	if (!line) return null;
	return line.split(/(\s+)/).map((t) => ({ t, hit: /\S/.test(t) && terms.some((term) => fold(t).replace(/[^\p{L}\p{N}]/gu, '').startsWith(term)) }));
}

function decorate(rows: Record<string, unknown>[], terms: string[]): SongListItem[] {
	if (!rows.length) return [];
	const ids = rows.map((r) => Number(r.id));
	const marks = ids.map(() => '?').join(',');
	const tags = all<{ song_id: number; name: string; color: string | null }>(
		`SELECT st.song_id, t.name, g.color FROM song_tags st JOIN tags t ON t.id = st.tag_id LEFT JOIN tag_groups g ON g.id = t.group_id
		 WHERE st.song_id IN (${marks}) ORDER BY g.position IS NULL, g.position, t.name`, ...ids);
	const instr = all<{ song_id: number; name: string }>(
		`SELECT si.song_id, i.name FROM song_instruments si JOIN instruments i ON i.id = si.instrument_id WHERE si.song_id IN (${marks}) ORDER BY i.id`, ...ids);
	return rows.map((r) => ({
		id: Number(r.id),
		title: String(r.title),
		artist: (r.artist as string | null) ?? null,
		category: (r.category as string | null) ?? null,
		public: !!r.public,
		nsfw: !!r.nsfw,
		needsReview: !!r.needs_review,
		difficulty: (r.difficulty as Difficulty | null) ?? null,
		views: Number(r.views),
		tags: tags.filter((t) => t.song_id === r.id).map(({ name, color }) => ({ name, color })),
		instruments: instr.filter((i) => i.song_id === r.id).map((i) => i.name),
		line: terms.length ? matchedLine(String(r.lyrics), terms) : null
	}));
}

const LIST = `SELECT s.id, s.title, s.artist, c.name AS category, s.public, s.nsfw, s.needs_review, s.difficulty, s.views, s.lyrics
	FROM songs s LEFT JOIN categories c ON c.id = s.category_id`;

/** The library: with a query it searches titles, artists and lyrics, most opened first. */
export function library(q: string, limit = 60) {
	const terms = termsOf(q);
	if (!terms.length) {
		const total = one<{ n: number }>('SELECT count(*) AS n FROM songs')!.n;
		return { total, songs: decorate(all(`${LIST} ORDER BY s.views DESC LIMIT ?`, limit), []) };
	}
	const match = terms.map((t) => `"${t}"*`).join(' ');
	const total = one<{ n: number }>('SELECT count(*) AS n FROM songs_fts WHERE songs_fts MATCH ?', match)!.n;
	const rows = all(`${LIST} JOIN songs_fts f ON f.rowid = s.id WHERE songs_fts MATCH ? ORDER BY s.views DESC LIMIT ?`, match, limit);
	return { total, songs: decorate(rows, terms) };
}

export function categories() {
	return all<{ name: string; n: number }>(
		'SELECT c.name, count(s.id) AS n FROM categories c LEFT JOIN songs s ON s.category_id = c.id GROUP BY c.id HAVING n > 0 ORDER BY n DESC');
}

export function song(id: number) {
	const r = one(`${LIST.replace('s.lyrics', 's.lyrics, s.content, s.capo, s.youtube, s.created, s.modified, u.name AS owner')}
		LEFT JOIN users u ON u.id = s.owner_id WHERE s.id = ?`, id);
	if (!r) return null;
	const [item] = decorate([r], []);
	return { ...item, content: String(r.content), lyrics: String(r.lyrics), capo: Number(r.capo), youtube: r.youtube as string | null,
		created: String(r.created), modified: String(r.modified), owner: (r.owner as string | null) ?? null };
}

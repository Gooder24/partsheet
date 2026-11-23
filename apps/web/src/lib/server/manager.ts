import { transposeContent } from '@partsheet/engine';
import { all, one } from './db.ts';
import { decorateIds, type Viewer } from './songs.ts';
import { songbookKeys } from './songbookKeys.ts';
import { stepsTo } from '#lib/key.ts';
import { unique } from '#lib/songList.ts';

export type Person = { username: string; name: string };
export type FeedRow = { who: Person; what: string; sub: string | null; time: string };
export type FeedDay = { day: string; rows: FeedRow[] };

export function songbooks() {
	return all<{ id: number; name: string; description: string; song_count: number; categories: string; public: number; modified: string; username: string | null; owner: string | null }>(
		`SELECT b.id, b.name, b.description, b.categories,
		   -- the songs this site has, each once: the old count includes songs of other categories and repeats
		   (SELECT count(*) FROM songs s WHERE s.public = 1 AND ',' || b.songs || ',' LIKE '%-' || s.id || ',%') AS song_count, b.public, b.modified, u.username, u.name AS owner
		 FROM songbooks b LEFT JOIN users u ON u.id = b.owner_id ORDER BY b.modified DESC`
	).map((b) => ({ ...b, chapters: b.categories.split(',').filter((c) => c.trim()).length, owner: b.username ? { username: b.username, name: firstName(b.owner) } : null }));
}

/** One songbook with its songs in the songbook's order, grouped by chapter ("1-Name,2-Other" and "1-52,2-60,"),
 *  each with the key it is played in here when one was saved. */
export function songbook(id: number, viewer: Viewer) {
	const b = one<{ id: number; name: string; description: string; categories: string; songs: string; modified: string; owner_id: number | null; username: string | null; owner: string | null }>(
		`SELECT b.id, b.name, b.description, b.categories, b.songs, b.modified, b.owner_id, u.username, u.name AS owner
		 FROM songbooks b LEFT JOIN users u ON u.id = b.owner_id WHERE b.id = ? AND b.public = 1`, id);
	if (!b) return null;
	const pairs = b.songs.split(/[,;\s]+/).map((x) => x.match(/^(\d+)-(\d+)$/)).filter((m) => !!m).map((m) => [Number(m[1]), Number(m[2])] as const);
	const keys = songbookKeys(b.id);
	const songs = new Map(decorateIds(pairs.map(([, s]) => s), viewer).map((s) => [s.id, { ...s, key: keys[s.id] ?? null }]));
	const names = new Map(b.categories.split(',').map((c) => c.trim().match(/^(\d+)-(.*)$/)).filter((m) => !!m).map((m) => [Number(m[1]), m[2].trim()]));
	const chapters: { name: string; songs: NonNullable<ReturnType<typeof songs.get>>[] }[] = [];
	for (const [ch, sid] of pairs) {
		const s = songs.get(sid);
		if (!s) continue; // a song the site no longer lists
		const name = names.get(ch) ?? '';
		if (chapters.at(-1)?.name !== name) chapters.push({ name, songs: [] });
		chapters.at(-1)!.songs.push(s);
	}
	return { id: b.id, name: b.name, description: b.description.trim(), modified: b.modified, ownerId: b.owner_id, owner: b.username ? firstName(b.owner) : null, chapters };
}

/** A songbook as it goes to paper: each song once, in the songbook's order, with its text and chords in the
 *  songbook's key. */
// zero-width characters from the old site split words in printed PDFs ("neboj\u200d\u200dte")
const visible = (t = '') => t.replace(/[\u200b-\u200d\u2060\ufeff]/g, '');

export function songbookSheets(id: number, viewer: Viewer) {
	const book = songbook(id, viewer);
	if (!book) return null;
	const order = unique(book.chapters.flatMap((c) => c.songs));
	const text = new Map(all<{ id: number; content: string; lyrics: string; capo: number; capo_alt: number | null }>(
		`SELECT id, content, lyrics, capo, capo_alt FROM songs WHERE id IN (${order.map(() => '?').join(',') || 'NULL'})`, ...order.map((s) => s.id)).map((r) => [r.id, r]));
	return { id: book.id, name: book.name, description: book.description, private: order.some((s) => !s.public),
		songs: order.map((s) => {
			// the steps as the song page reads them, from the text as it is stored
			const raw = text.get(s.id)?.content ?? '';
			const steps = s.key ? stepsTo(raw, s.key) : null;
			return { id: s.id, title: s.title, artist: s.artist, content: visible(steps ? transposeContent(raw, steps) : raw), lyrics: visible(text.get(s.id)?.lyrics),
				capo: text.get(s.id)?.capo ?? 0, capoAlt: text.get(s.id)?.capo_alt ?? null };
		}) };
}

const firstName = (name: string | null) => (name ?? '').trim().split(/\s+/)[0] || '';
const DAYS = ['nedeľa', 'pondelok', 'utorok', 'streda', 'štvrtok', 'piatok', 'sobota'];
const dayLabel = (iso: string) => {
	const d = new Date(iso.slice(0, 10) + 'T12:00:00Z');
	return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()}. ${d.getUTCMonth() + 1}. ${d.getUTCFullYear()}`;
};
// "Added 'Sleep Louder' by Dom Louis", "Edited 'X' - Y", "Wishlisted 'X' - Y"
const titleOf = (desc: string) => desc.match(/'(.+)'(?: by | - )?(.*)$/)?.slice(1).map((s) => s.trim()) ?? [desc, ''];
const quote = (t: string) => `„${t}“`;
const few = (titles: string[]) => titles.slice(0, 3).join(', ') + (titles.length > 3 ? ` a ${titles.length - 3} ďalšie` : '');

// nouns, not verbs: Slovak past tense would have to guess everyone's gender
function phrase(type: string, items: string[]): [string, string | null] {
	const n = items.length;
	const [title, artist] = titleOf(items[0]);
	const titles = items.map((d) => titleOf(d)[0]);
	switch (type) {
		case 'add': return n > 1 ? [`${n} nových piesní`, few(titles)] : [`nová pieseň ${quote(title)}`, artist || null];
		case 'edit': return n > 1 ? [`úpravy ${n} piesní`, few([...new Set(titles)])] : [`úprava ${quote(title)}`, artist || null];
		case 'delete': return [n > 1 ? `${n} zmazaných piesní` : `zmazaná ${quote(title)}`, n > 1 ? few(titles) : null];
		case 'wishlist_add': return n > 1 ? [`${n} prianí do wishlistu`, few(titles)] : [`prianie ${quote(title)}`, artist || null];
		case 'Edited songbook': return [`úprava spevníka ${items[0].replace(/^User \S+ edited songbook /, '')}`, n > 1 ? `${n}× za deň` : null];
		case 'new_user': return ['nový člen skupiny', null];
		case 'Anketa': return ['vyplnená anketa', null];
		default: return [type, null];
	}
}

/** What happened, newest day first; a run of the same action by the same person is one row. */
export function feed(days = 5): FeedDay[] {
	const people = new Map(all<{ username: string; name: string }>('SELECT username, name FROM users').map((u) => [u.username, { username: u.username, name: firstName(u.name) }]));
	const rows = all<{ username: string; type: string; time: string; description: string }>('SELECT username, type, time, description FROM activity ORDER BY time DESC LIMIT 600');
	const out: FeedDay[] = [];
	let run: { day: string; username: string; type: string; items: string[]; time: string } | null = null;
	const flush = () => {
		if (!run) return;
		const [what, sub] = phrase(run.type, run.items.reverse());
		const who = people.get(run.username) ?? { username: run.username, name: run.username };
		let day = out.at(-1);
		if (!day || day.day !== dayLabel(run.day)) out.push((day = { day: dayLabel(run.day), rows: [] }));
		day.rows.push({ who, what, sub, time: run.time.slice(11, 16) });
	};
	for (const r of rows) {
		const day = r.time.slice(0, 10);
		// an edit right after adding the same song belongs to the add
		if (run && run.day === day && run.username === r.username && (run.type === r.type || (run.type === 'edit' && r.type === 'add' && titleOf(run.items.at(-1)!)[0] === titleOf(r.description)[0]))) {
			if (run.type !== r.type) { run.type = 'add'; run.items = [r.description]; } else run.items.push(r.description);
			continue;
		}
		flush();
		if (out.length >= days && dayLabel(day) !== out.at(-1)?.day) { run = null; break; }
		run = { day, username: r.username, type: r.type, items: [r.description], time: r.time };
	}
	flush();
	return out.slice(0, days);
}

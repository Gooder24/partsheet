import { all } from './db.ts';

export type Person = { username: string; name: string };
export type FeedRow = { who: Person; what: string; sub: string | null; time: string };
export type FeedDay = { day: string; rows: FeedRow[] };

export function songbooks() {
	return all<{ id: number; name: string; description: string; song_count: number; categories: string; public: number; modified: string; username: string | null; owner: string | null }>(
		`SELECT b.id, b.name, b.description, b.song_count, b.categories, b.public, b.modified, u.username, u.name AS owner
		 FROM songbooks b LEFT JOIN users u ON u.id = b.owner_id ORDER BY b.modified DESC`
	).map((b) => ({ ...b, chapters: b.categories.split(',').filter((c) => c.trim()).length, owner: b.username ? { username: b.username, name: firstName(b.owner) } : null }));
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

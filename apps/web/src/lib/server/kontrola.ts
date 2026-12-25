// Checking a song's words against its recording, side by side. /kontrola opens the first song whose words the import was
// not sure of (lib/kontrola.ts), then offers the others „bez kontroly“; both only with a YouTube video, the ones the user
// may edit, in title order. „Overené – ďalšia“ on /[mode]/song/[id]/kontrola marks the song checked and opens the next one
// of the same queue. Whoever may edit a song with unsure words gets the check right away when opening it (its page sends
// there, ?text shows the page).
import { all } from './db.ts';
import type { User } from './auth.ts';
import type { SongEdit } from './edit.ts';
import { DOUBT, TAG, UNSURE } from '#lib/kontrola.ts';

/** The edit that marks a song checked: no longer „bez kontroly“, nor tagged unsure. */
export const checked = (edit: SongEdit): SongEdit => ({ ...edit, needsReview: false, tags: edit.tags.filter((t) => t !== TAG && !UNSURE.includes(t)) });

const tagged = (n: number) => `EXISTS (SELECT 1 FROM song_tags st JOIN tags t ON t.id = st.tag_id WHERE st.song_id = s.id AND t.name IN (${Array(n).fill('?').join(', ')}))`;
// the same as waiting() in lib/kontrola.ts
const WAITING = `(${tagged(1)} OR (s.public = 1 AND s.needs_review = 1 AND (instr(s.content, ?) > 0 OR ${tagged(UNSURE.length)})))`;

function ids(user: User, where: string): number[] {
	return all<{ id: number; title: string }>(
		`SELECT s.id, s.title FROM songs s WHERE ${where} AND s.youtube IS NOT NULL AND s.youtube != '' AND (s.owner_id = ? OR ?)`,
		TAG, DOUBT, ...UNSURE, user.id, user.admin ? 1 : 0
	)
		.sort((a, b) => a.title.localeCompare(b.title, 'sk') || a.id - b.id)
		.map((r) => r.id);
}
/** Ids of the songs whose words this user has to compare with the recording. */
export const queue = (user: User) => ids(user, WAITING);
/** Ids of the other songs „bez kontroly“, whose words the import was sure of. */
export const others = (user: User) => ids(user, `NOT ${WAITING} AND s.public = 1 AND s.needs_review = 1`);
/** The queue a song is in; the first one for a song that is in none. */
export function queueOf(user: User, id: number): number[] {
	const first = queue(user);
	if (first.includes(id)) return first;
	const rest = others(user);
	return rest.includes(id) ? rest : first;
}

/** The song after this one in its queue (the queue's first when it is not in it), or null when nothing else is left.
 * Asked before a save that may take it out of the queue, so the song still has its place. */
export function nextAfter(user: User, id: number): number | null {
	const order = queueOf(user, id);
	const rest = order.filter((x) => x !== id);
	if (!rest.length) return null;
	const at = order.indexOf(id);
	return at < 0 ? rest[0]! : (order[at + 1] ?? rest[0]!);
}

// Checking a song's words against its recording, side by side. In Dvorište: the public songs „bez kontroly“ whose words
// the import was not sure of (tagged „Veľa neistých slov“ or „Neopravené modelom“, dvoriste-f3 scripts/f3.ts) with a
// YouTube video, the ones the user may edit, in title order. /kontrola opens the
// first; „Overené – ďalšia“ on /[mode]/song/[id]/kontrola marks it checked and opens the next. Whoever may edit such a
// song gets the check right away when opening the song (its page sends there, ?text shows the page).
// Only this file says what „waiting for a check“ is: Partsheet's main counts its songs tagged „overiť s nahrávkou“.
import { all } from './db.ts';
import type { User } from './auth.ts';
import type { SongEdit } from './edit.ts';

/** The tags of words taken down from a recording that a person has to compare with it. */
export const UNSURE = ['Veľa neistých slov', 'Neopravené modelom'];

/** Whether a song waits for a check against its recording: public, „bez kontroly“ and with words the import was not sure of. */
export const waiting = (s: { public: boolean; needsReview: boolean; tags: { name: string }[] }) =>
	s.public && s.needsReview && s.tags.some((t) => UNSURE.includes(t.name));

/** The edit that marks a song checked: no longer „bez kontroly“, nor tagged unsure. */
export const checked = (edit: SongEdit): SongEdit => ({ ...edit, needsReview: false, tags: edit.tags.filter((t) => !UNSURE.includes(t)) });

/** The video's id from a watch, short or embed link, or null. */
export function videoId(url: string | null): string | null {
	return url?.match(/(?:[?&]v=|youtu\.be\/|\/embed\/|\/shorts\/)([\w-]{11})/)?.[1] ?? null;
}

/** Ids of the songs waiting for a check by this user, in title order. */
export function queue(user: User): number[] {
	return all<{ id: number; title: string }>(
		`SELECT s.id, s.title FROM songs s
		 WHERE s.public = 1 AND s.needs_review = 1 AND s.youtube IS NOT NULL AND s.youtube != '' AND (s.owner_id = ? OR ?)
		   AND s.id IN (SELECT st.song_id FROM song_tags st JOIN tags t ON t.id = st.tag_id WHERE t.name IN (${UNSURE.map(() => '?').join(', ')}))`,
		user.id, user.admin ? 1 : 0, ...UNSURE
	)
		.sort((a, b) => a.title.localeCompare(b.title, 'sk') || a.id - b.id)
		.map((r) => r.id);
}

/** The song after this one in the queue (the queue's first when it is not in it), or null when nothing else is left.
 * Asked before a save that may drop the tag, so the song still has its place. */
export function nextAfter(user: User, id: number): number | null {
	const order = queue(user);
	const rest = order.filter((x) => x !== id);
	if (!rest.length) return null;
	const at = order.indexOf(id);
	return at < 0 ? rest[0]! : (order[at + 1] ?? rest[0]!);
}

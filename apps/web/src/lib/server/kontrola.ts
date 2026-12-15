// Checking a song's words against its recording, side by side: songs tagged „overiť s nahrávkou“ (words taken down
// from a recording, not from a published text) and songs „na kontrolu“ (public, not finished yet), each with a YouTube
// video, the ones the user may edit, in title order.
// /kontrola opens the first; „Overené – ďalšia“ on /[mode]/song/[id]/kontrola drops the tag and opens the next. Whoever
// may edit such a song gets the check right away when opening the song (its page sends there, ?text shows the page).
// Only this file says what „waiting for a check“ is: the Dvorište branch counts its songs „bez kontroly“ instead.
import { all } from './db.ts';
import type { User } from './auth.ts';
import type { SongEdit } from './edit.ts';

export const TAG = 'overiť s nahrávkou';

/** Whether a song waits for a check against its recording. */
export const waiting = (s: { tags: { name: string }[]; public: boolean; needsReview: boolean }) =>
	s.tags.some((t) => t.name === TAG) || (s.public && s.needsReview);

/** The edit that marks a song checked: no tag, no longer „na kontrolu“. */
export const checked = (edit: SongEdit): SongEdit => ({ ...edit, needsReview: false, tags: edit.tags.filter((t) => t !== TAG) });

/** The video's id from a watch, short or embed link, or null. */
export function videoId(url: string | null): string | null {
	return url?.match(/(?:[?&]v=|youtu\.be\/|\/embed\/|\/shorts\/)([\w-]{11})/)?.[1] ?? null;
}

/** Ids of the songs waiting for a check by this user, in title order. */
export function queue(user: User): number[] {
	return all<{ id: number; title: string }>(
		`SELECT s.id, s.title FROM songs s
		 WHERE (EXISTS (SELECT 1 FROM song_tags st JOIN tags t ON t.id = st.tag_id WHERE st.song_id = s.id AND t.name = ?)
		        OR (s.public = 1 AND s.needs_review = 1))
		   AND s.youtube IS NOT NULL AND s.youtube != '' AND (s.owner_id = ? OR ?)`,
		TAG, user.id, user.admin ? 1 : 0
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

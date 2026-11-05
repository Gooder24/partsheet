// The list a song was opened from (library or search), kept for this tab so Späť/Ďalej and swipe follow it.

export type ListedSong = { id: number; title: string; artist?: string | null };
// q: the search words, search: the whole query of the list's address, so Späť goes back to the same list
export type SongList = { q: string; search?: string; songs: ListedSong[] };
export type Neighbours = { index: number; total: number; q: string; search: string; prev: ListedSong | null; next: ListedSong | null };

const KEY = 'partsheet.list';

export function rememberList(list: SongList) {
	try { sessionStorage.setItem(KEY, JSON.stringify(list)); } catch { /* private mode without storage: no Ďalej */ }
}

export function recalledList(): SongList | null {
	try { return JSON.parse(sessionStorage.getItem(KEY) ?? 'null'); } catch { return null; }
}

export function neighbours(list: SongList | null, id: number): Neighbours | null {
	const i = list?.songs.findIndex((s) => s.id === id) ?? -1;
	if (!list || i < 0) return null;
	return { index: i, total: list.songs.length, q: list.q, search: list.search ?? (list.q ? `?q=${encodeURIComponent(list.q)}` : ''), prev: list.songs[i - 1] ?? null, next: list.songs[i + 1] ?? null };
}

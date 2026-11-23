// The list a song was opened from (library or search), kept for this tab so Späť/Ďalej and swipe follow it.

// key: in a songbook, the key the song is played in there
export type ListedSong = { id: number; title: string; artist?: string | null; key?: string | null };
// q: the search words, search: the whole query of the list's address, so Späť goes back to the same list;
// a list from outside the library (a songbook) brings its own title and the address Späť goes to, and
// `book` says which songbook it is and whether this person may save its keys
export type SongList = { q: string; search?: string; title?: string; back?: string; book?: { id: number; editable: boolean }; songs: ListedSong[] };
export type Neighbours = { index: number; total: number; q: string; search: string; prev: ListedSong | null; next: ListedSong | null };

const KEY = 'partsheet.list';

export function rememberList(list: SongList) {
	try { sessionStorage.setItem(KEY, JSON.stringify(list)); } catch { /* private mode without storage: no Ďalej */ }
}

/** Signing out forgets the list: it may name the person's private songs. */
export function forgetList() {
	try { sessionStorage.removeItem(KEY); } catch { /* no storage, nothing kept */ }
}

export function recalledList(): SongList | null {
	try {
		const list: SongList | null = JSON.parse(sessionStorage.getItem(KEY) ?? 'null');
		// a songbook can hold a song in several chapters; the list walks it once
		return list && { ...list, songs: unique(list.songs) };
	} catch { return null; }
}

type Book = { id: number; name: string; chapters: { songs: ListedSong[] }[] };

/** The list a songbook's songs are walked in: its order, each song once, with the songbook's keys. */
export const bookList = (book: Book, editable: boolean): SongList => ({
	q: '', title: book.name, back: `/manager/${book.id}`, book: { id: book.id, editable },
	songs: unique(book.chapters.flatMap((c) => c.songs)).map(({ id, title, artist, key }) => ({ id, title, artist, key }))
});

/** The songs without repeats, each where it first appears. */
export const unique = <T extends { id: number }>(songs: T[]) => songs.filter((s, i) => songs.findIndex((x) => x.id === s.id) === i);

export function neighbours(list: SongList | null, id: number): Neighbours | null {
	const i = list?.songs.findIndex((s) => s.id === id) ?? -1;
	if (!list || i < 0) return null;
	return { index: i, total: list.songs.length, q: list.q, search: list.search ?? (list.q ? `?q=${encodeURIComponent(list.q)}` : ''), prev: list.songs[i - 1] ?? null, next: list.songs[i + 1] ?? null };
}

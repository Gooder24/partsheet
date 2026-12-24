import { now, subor } from './subor.ts';

// Reference versions of a song imported from a trusted book (e.g. Godzone spevník, Kapucíni a Stanley):
// { "<song id>": BookSource[] } in data/song-sources.json next to the database. The weekly sync rebuilds
// the database from spevnik.mustangy.sk and never touches this file, so Karchi's edited version stays first
// for readers while the book's exact version remains attached as a reference.
export type BookSource = {
	source: string;
	title: string;
	artist: string | null;
	capo: number;
	content: string;
	by: string;
	at: string;
};

const { look, read, write } = subor<Record<string, BookSource[]>>('song-sources.json', {});

export const sourcesOf = (songId: number): BookSource[] => look()[songId] ?? [];

/** Attaches or updates a book source version on a song (deduped by source name). */
export function saveSource(songId: number, entry: Omit<BookSource, 'at'> & { at?: string }) {
	const all = read();
	const list = all[songId] ?? [];
	const saved: BookSource = { ...entry, at: entry.at ?? now() };
	const idx = list.findIndex((x) => x.source.toLowerCase() === saved.source.toLowerCase());
	if (idx >= 0) list[idx] = saved;
	else list.push(saved);
	all[songId] = list;
	write(all);
}

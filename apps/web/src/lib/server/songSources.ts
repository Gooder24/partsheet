import fs from 'node:fs';
import path from 'node:path';
import { dbFile } from './db.ts';

// Reference versions of a song imported from a trusted book (e.g. Godzone spevník, Kapucíni a Stanley):
// { "<song id>": BookSource[] } in data/song-sources.json next to the database. The weekly sync rebuilds
// the database from spevnik.mustangy.sk and never touches this file, so Karchi's edited version stays first
// for readers while the book's exact version remains attached as a reference.
const file = () => path.join(path.dirname(dbFile), 'song-sources.json');

export type BookSource = {
	source: string;
	title: string;
	artist: string | null;
	capo: number;
	content: string;
	by: string;
	at: string;
};

type All = Record<string, BookSource[]>;

const read = (): All => (fs.existsSync(file()) ? JSON.parse(fs.readFileSync(file(), 'utf8')) : {});
const now = () => new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Bratislava' });

export const sourcesOf = (songId: number): BookSource[] => read()[songId] ?? [];

/** Attaches or updates a book source version on a song (deduped by source name). */
export function saveSource(songId: number, entry: Omit<BookSource, 'at'> & { at?: string }) {
	const all = read();
	const list = all[songId] ?? [];
	const saved: BookSource = { ...entry, at: entry.at ?? now() };
	const idx = list.findIndex((x) => x.source.toLowerCase() === saved.source.toLowerCase());
	if (idx >= 0) list[idx] = saved;
	else list.push(saved);
	all[songId] = list;
	const target = file();
	const tmp = `${target}.${process.pid}.tmp`;
	fs.writeFileSync(tmp, JSON.stringify(all, null, 2) + '\n');
	fs.renameSync(tmp, target);
}

/** Removes one book source version from a song. */
export function removeSource(songId: number, source: string) {
	const all = read();
	const list = (all[songId] ?? []).filter((x) => x.source !== source);
	if (list.length) all[songId] = list;
	else delete all[songId];
	const target = file();
	const tmp = `${target}.${process.pid}.tmp`;
	fs.writeFileSync(tmp, JSON.stringify(all, null, 2) + '\n');
	fs.renameSync(tmp, target);
}

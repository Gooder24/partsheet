import fs from 'node:fs';
import path from 'node:path';
import { dbFile } from './db.ts';

// The key each song is played in within a songbook: { "<songbook id>": { "<song id>": "G" } } in
// data/songbook-keys.json next to the database. The sync rebuilds the database but never touches this file,
// and the old site has no such thing.
const file = path.join(path.dirname(dbFile), 'songbook-keys.json');
type Keys = Record<string, Record<string, string>>;

const read = (): Keys => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {});

/** Song id → key for one songbook. */
export const songbookKeys = (bookId: number): Record<string, string> => read()[bookId] ?? {};

const write = (all: Keys) => {
	const tmp = `${file}.${process.pid}.tmp`;
	fs.writeFileSync(tmp, JSON.stringify(all, null, 2) + '\n');
	fs.renameSync(tmp, file);
};

/** Saves the key a song is played in within a songbook; null takes it away. */
export function saveSongbookKey(bookId: number, songId: number, key: string | null) {
	const all = read();
	const book = (all[bookId] ??= {});
	if (key) book[songId] = key;
	else delete book[songId];
	if (!Object.keys(book).length) delete all[bookId];
	write(all);
}

/** Saves the keys of a whole songbook at once; the ones it had before go. */
export function replaceSongbookKeys(bookId: number, keys: Record<number, string>) {
	const all = read();
	if (!all[bookId] && !Object.keys(keys).length) return;
	if (Object.keys(keys).length) all[bookId] = { ...keys };
	else delete all[bookId];
	write(all);
}

import fs from 'node:fs';
import path from 'node:path';
import { dbFile } from './db.ts';

/** What tells one state of a file from another; '' when it is not there. */
export function stampOf(file: string): string {
	const s = fs.statSync(file, { throwIfNoEntry: false });
	return s ? `${s.ino} ${s.mtimeMs} ${s.size}` : '';
}

/** A JSON file next to the database: the weekly sync rebuilds the database but never touches it. A write replaces the
 *  whole file at once, so a reader never sees half of it. */
export function subor<T>(name: string, prazdny: T, mode = 0o666) {
	const file = path.join(path.dirname(dbFile), name);
	const read = (): T => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : structuredClone(prazdny));
	// what is read on almost every page and changes a few times a week: kept until the file on the disk is another one
	let kept: { stamp: string; data: T } | undefined;
	return {
		/** a copy of its own, to change and write */
		read,
		/** for reading only: everyone gets the same one, not read again until the file changes */
		look(): T {
			const stamp = stampOf(file);
			if (kept?.stamp !== stamp) kept = { stamp, data: read() };
			return kept.data;
		},
		write(data: T) {
			const tmp = `${file}.${process.pid}.tmp`;
			fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', { mode });
			fs.renameSync(tmp, file);
		}
	};
}

/** Local time as the old site and the sync write it: "2026-12-24 10:05:00". */
export const now = () => new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Bratislava' });

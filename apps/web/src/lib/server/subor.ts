import fs from 'node:fs';
import path from 'node:path';
import { dbFile } from './db.ts';

/** A JSON file next to the database: the weekly sync rebuilds the database but never touches it. A write replaces the
 *  whole file at once, so a reader never sees half of it. */
export function subor<T>(name: string, prazdny: T) {
	const file = path.join(path.dirname(dbFile), name);
	return {
		read: (): T => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : structuredClone(prazdny)),
		write(data: T) {
			const tmp = `${file}.${process.pid}.tmp`;
			fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n');
			fs.renameSync(tmp, file);
		}
	};
}

/** Local time as the old site and the sync write it: "2026-12-24 10:05:00". */
export const now = () => new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Bratislava' });

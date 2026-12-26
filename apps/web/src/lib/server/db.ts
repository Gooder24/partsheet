import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// data/partsheet.sqlite from scripts/migrate-dump.mjs. The app reads through `db`; songs and songbooks are
// saved by edit.ts and songbookEdit.ts with inTransaction, through a connection of its own.
// In multi-site mode (PARTSHEET_SITES in serve.js), each build directory registers its canonical DB path and
// exactly one mapping must match import.meta.url (never silently falling back to another site's DB).
function resolveDbFile(): string {
	const dbsByDir = (globalThis as { __partsheetDbByDir?: [string, string][] }).__partsheetDbByDir;
	if (dbsByDir !== undefined) {
		const selfUrl = pathToFileURL(fs.realpathSync(fileURLToPath(import.meta.url))).href;
		const matches = dbsByDir.filter(([prefix]) => selfUrl.startsWith(prefix));
		if (matches.length !== 1) throw new Error(`multi-site DB match for ${selfUrl}: expected 1, got ${matches.length}`);
		return matches[0]![1];
	}
	return process.env.PARTSHEET_DB ?? path.resolve(process.cwd(), '../../data/partsheet.sqlite');
}
export const dbFile = resolveDbFile();
export const db = new DatabaseSync(dbFile, { readOnly: true });
db.exec('PRAGMA cache_size = -1000');

// a database from before 26. 12. 2026 gets the columns that came with the parodies (scripts/schema.sql)
{
	const has = new Set(db.prepare("SELECT name FROM pragma_table_info('songs')").all().map((c) => c.name));
	const missing = ['original_url TEXT', 'original_title TEXT', 'original_artist TEXT', 'dark INTEGER NOT NULL DEFAULT 0', 'chord_checks TEXT'].filter((c) => !has.has(c.split(' ')[0]!));
	if (has.size && missing.length) {
		const rw = new DatabaseSync(dbFile);
		for (const c of missing) rw.exec(`ALTER TABLE songs ADD COLUMN ${c}`);
		rw.close();
	}
}

export type Row = Record<string, string | number | null>;
export const all = <T = Row>(sql: string, ...args: (string | number | null)[]) => db.prepare(sql).all(...args) as T[];
export const one = <T = Row>(sql: string, ...args: (string | number | null)[]) => db.prepare(sql).get(...args) as T | undefined;

/** Runs `run` on the database in one transaction, taken back when it throws. */
export function inTransaction<T>(run: (db: DatabaseSync) => T): T {
	const db = new DatabaseSync(dbFile);
	try {
		db.exec('BEGIN IMMEDIATE');
		const result = run(db);
		db.exec('COMMIT');
		return result;
	} catch (e) {
		if (db.isTransaction) db.exec('ROLLBACK');
		throw e;
	} finally {
		db.close();
	}
}

/** Takes a song out of the index of words. FTS5 leaves a row id over 2^53 behind, which Node 26 refuses to give back as a number:
 *  the next statement on this connection has to be an INSERT, or none. */
export function unindex(db: DatabaseSync, id: number) {
	const gone = db.prepare('DELETE FROM songs_fts WHERE rowid = ?');
	gone.setReadBigInts(true);
	gone.run(id);
}

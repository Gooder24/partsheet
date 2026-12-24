import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';

// data/partsheet.sqlite from scripts/migrate-dump.mjs. The app reads through `db`; songs and songbooks are
// saved by edit.ts and songbookEdit.ts with inTransaction, through a connection of its own.
export const dbFile = process.env.PARTSHEET_DB ?? path.resolve(process.cwd(), '../../data/partsheet.sqlite');
export const db = new DatabaseSync(dbFile, { readOnly: true });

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

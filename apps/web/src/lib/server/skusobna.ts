import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { lyricsOf } from '@partsheet/engine';
import { afterAll } from 'vitest';

/** For tests: a database with the real schema and what `sql` puts in it, in a folder of its own that goes when the test
 *  file ends. The app opens it through PARTSHEET_DB, so import the module under test after this. `sql` has lyrics_of()
 *  for the index of words, which holds no chords. */
export function skusobnaDb(sql = '') {
	const dir = fs.mkdtempSync(path.join(fs.existsSync('/dev/shm') ? '/dev/shm' : os.tmpdir(), 'partsheet-test-'));
	const file = path.join(dir, 'test.sqlite');
	const db = new DatabaseSync(file);
	db.function('lyrics_of', (content) => lyricsOf(String(content)));
	db.exec(fs.readFileSync(new URL('../../../../../scripts/schema.sql', import.meta.url), 'utf8') + sql);
	db.close();
	process.env.PARTSHEET_DB = file;
	afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
	return { dir, file };
}

/** What a query finds in a file of the database, opened only for it. */
export function dbRows(file: string, sql: string, ...a: (string | number)[]) {
	const db = new DatabaseSync(file);
	try {
		return db.prepare(sql).all(...a);
	} finally {
		db.close();
	}
}

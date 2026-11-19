import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, describe, expect, it } from 'vitest';

// the keys live next to the database the app opens
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'partsheet-keys-'));
new DatabaseSync(path.join(dir, 'test.sqlite')).close();
process.env.PARTSHEET_DB = path.join(dir, 'test.sqlite');
const { saveSongbookKey, songbookKeys } = await import('./songbookKeys.ts');
const file = path.join(dir, 'songbook-keys.json');
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('songbook keys', () => {
	it('has none before anything is saved', () => {
		expect(songbookKeys(1002)).toEqual({});
	});
	it('keeps a key per song and songbook in data/songbook-keys.json', () => {
		saveSongbookKey(1002, 626, 'G');
		saveSongbookKey(1002, 100048, 'Hm');
		saveSongbookKey(7, 626, 'C');
		expect(songbookKeys(1002)).toEqual({ 626: 'G', 100048: 'Hm' });
		expect(songbookKeys(7)).toEqual({ 626: 'C' });
		expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({ 1002: { 626: 'G', 100048: 'Hm' }, 7: { 626: 'C' } });
	});
	it('replaces a key and takes it away, the songbook too when it has none left', () => {
		saveSongbookKey(1002, 626, 'A');
		expect(songbookKeys(1002)[626]).toBe('A');
		saveSongbookKey(7, 626, null);
		expect(songbookKeys(7)).toEqual({});
		expect(Object.keys(JSON.parse(fs.readFileSync(file, 'utf8')))).toEqual(['1002']);
	});
});

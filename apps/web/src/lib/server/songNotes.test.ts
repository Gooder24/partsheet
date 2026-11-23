import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, describe, expect, it } from 'vitest';

// the notes live next to the database the app opens
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'partsheet-notes-'));
const db = new DatabaseSync(path.join(dir, 'test.sqlite'));
db.exec("CREATE TABLE user_settings (user_id INTEGER PRIMARY KEY, instruments TEXT NOT NULL DEFAULT ''); INSERT INTO user_settings VALUES (10, 'Guitar,Violin')");
db.close();
process.env.PARTSHEET_DB = path.join(dir, 'test.sqlite');
const { cleanAbc, myInstruments, notesOf, saveNotes } = await import('./songNotes.ts');
const file = path.join(dir, 'song-notes.json');
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const tune = 'X:1\nT:Ladce misie\nM:4/4\nL:1/8\nK:Dm\n"Dm"D2 F2 A4 |]';

describe('song notes', () => {
	it('keeps one ABC tune per song in data/song-notes.json and takes it away', () => {
		expect(notesOf(900006)).toBeNull();
		saveNotes(900006, tune + '\n', 'karel', 'z nahrávky');
		expect(notesOf(900006)).toMatchObject({ abc: tune + '\n', by: 'karel', source: 'z nahrávky' });
		expect(Object.keys(JSON.parse(fs.readFileSync(file, 'utf8')))).toEqual(['900006']);
		saveNotes(900006, null, 'karel', '');
		expect(notesOf(900006)).toBeNull();
	});

	it('takes only a tune with a key and notes', () => {
		expect(cleanAbc(tune.replace(/\n/g, '\r\n') + '   \n\n')).toBe(tune + '\n');
		expect(cleanAbc('X:1\nT:t\n"Dm"z8 |')).toBeNull();
		expect(cleanAbc('X:1\nK:Dm\n"Dm"z8 |')).toBeNull();
		expect(cleanAbc('')).toBeNull();
	});

	it('reads Môj part of a person', () => {
		expect(myInstruments(10)).toEqual(['Guitar', 'Violin']);
		expect(myInstruments(11)).toEqual([]);
		expect(myInstruments(undefined)).toEqual([]);
	});
});

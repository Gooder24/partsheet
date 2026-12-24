import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { skusobnaDb } from './skusobna.ts';

// the notes live next to the database the app opens
const { dir } = skusobnaDb("INSERT INTO users (id, username, name, password_hash, created) VALUES (10, 'x', 'X', '', ''); INSERT INTO user_settings (user_id, instruments) VALUES (10, 'Guitar,Violin')");
const { cleanAbc, myInstruments, notesOf, saveNotes } = await import('./songNotes.ts');
const file = path.join(dir, 'song-notes.json');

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

import fs from 'node:fs';
import path from 'node:path';
import { dbFile, one } from './db.ts';
import type { Notes } from '#lib/notes/parts.ts';
import { tempoOf } from '#lib/notes/edit.ts';

export type { Notes };

// The notes of a song for Noty, as one ABC tune in the key the song sounds in (lib/notes): { "<song id>": Notes }
// in data/song-notes.json next to the database. The sync rebuilds the database but never touches this file, and the
// old site has no notes at all.
const file = path.join(path.dirname(dbFile), 'song-notes.json');
type All = Record<string, Notes>;

const read = (): All => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {});
// the old site and the sync write local time
const now = () => new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Bratislava' });

export const notesOf = (songId: number): Notes | null => read()[songId] ?? null;

/** When each song's notes last changed: the offline list counts it as a change of the song (its tempo is on its pages). */
export const notesChanged = (): Map<number, string> => new Map(Object.entries(read()).map(([id, n]) => [Number(id), n.at]));

/** Each song whose notes give a tempo, with its beats a minute: what the library's Tempo filter sorts by. */
export const tempos = (): Map<number, number> =>
	new Map(Object.entries(read()).flatMap(([id, n]) => { const t = tempoOf(n.abc); return t ? [[Number(id), t] as const] : []; }));

/** An ABC tune Noty can keep: a header with K: and at least one note, of a size a song has. */
export function cleanAbc(text: string): string | null {
	const abc = text.replace(/\r\n?/g, '\n').split('\n').map((l) => l.trimEnd()).join('\n').trim();
	if (!abc || abc.length > 50_000 || !/^K:/m.test(abc)) return null;
	const body = abc.slice(abc.search(/^K:.*$/m)).split('\n').slice(1).join('\n').replace(/"[^"]*"/g, '');
	return /[A-Ga-g]/.test(body) ? abc + '\n' : null;
}

/** Saves the notes of a song; null takes them away. */
export function saveNotes(songId: number, abc: string | null, by: string, source: string) {
	const all = read();
	if (abc) all[songId] = { abc, by, at: now(), source };
	else delete all[songId];
	const tmp = `${file}.${process.pid}.tmp`;
	fs.writeFileSync(tmp, JSON.stringify(all, null, 2) + '\n');
	fs.renameSync(tmp, file);
}

/** The instruments a person picked in Môj part, as the database names them ("Violin"). */
export const myInstruments = (userId: number | undefined): string[] =>
	userId ? String(one<{ instruments: string }>('SELECT instruments FROM user_settings WHERE user_id = ?', userId)?.instruments ?? '')
		.split(',').map((s) => s.trim()).filter(Boolean) : [];

import { one } from './db.ts';
import { now, subor } from './subor.ts';
import type { Notes } from '#lib/notes/parts.ts';
import { tempoOf } from '#lib/notes/edit.ts';

export type { Notes };

// The notes of a song for Noty, as one ABC tune in the key the song sounds in (lib/notes): { "<song id>": Notes }
// in data/song-notes.json next to the database. The sync rebuilds the database but never touches this file, and the
// old site has no notes at all.
const { look, read, write } = subor<Record<string, Notes>>('song-notes.json', {});

export const notesOf = (songId: number): Notes | null => look()[songId] ?? null;

/** When each song's notes last changed: the offline list counts it as a change of the song (its tempo is on its pages). */
export const notesChanged = (): Map<number, string> => new Map(Object.entries(read()).map(([id, n]) => [Number(id), n.at]));

/** Each song whose notes give a tempo, with its beats a minute: what the library's Tempo filter sorts by. */
export const tempos = (): Map<number, number> =>
	new Map(Object.entries(look()).flatMap(([id, n]) => { const t = tempoOf(n.abc); return t ? [[Number(id), t] as const] : []; }));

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
	write(all);
}

/** The instruments a person picked in Môj part, as the database names them ("Violin"). */
export const myInstruments = (userId: number | undefined): string[] =>
	userId ? String(one<{ instruments: string }>('SELECT instruments FROM user_settings WHERE user_id = ?', userId)?.instruments ?? '')
		.split(',').map((s) => s.trim()).filter(Boolean) : [];

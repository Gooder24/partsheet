import crypto from 'node:crypto';
import path from 'node:path';
import type { User } from './auth.ts';
import { all, dbFile } from './db.ts';
import { dnes } from './kalendar.ts';
import { queue } from './kontrola.ts';
import { feed, songbook, songbooks } from './manager.ts';
import { program, zoznamProgramov } from './program.ts';
import { programy } from './programStore.ts';
import { songbookKeys } from './songbookKeys.ts';
import { myInstruments, notesOf } from './songNotes.ts';
import { categories, facets, previewSong, seesPrivate, songs } from './songs.ts';
import { sourcesOf } from './songSources.ts';
import { kamPatria, upraviSpevnik } from './spolocenstva.ts';
import { stampOf } from './subor.ts';
import { piesne } from './zaradenie.ts';
import { SITE } from '#lib/web.ts';
import { defaultPart } from '#lib/notes/parts.ts';
import { plusDni } from '#lib/program/den.ts';
import { kamSaHodi } from '#lib/program/typy.ts';
import { FORMAT, type Frame, type Me, type State, type WholeSong } from '#lib/spevnik.ts';

// What the phone downloads of the songbook (lib/spevnik.ts), only what everyone sees. Songs by their ids, or all.
// chords: where a visitor reads only words (SITE.hostTexty), the phone of someone signed in has the chords too
export function wholeSongs(ids?: number[], chords = !SITE.hostTexty): (WholeSong & { lyrics: string })[] {
	const kam = SITE.duchovne ? new Map(piesne(null, ids).map((p) => [p.id, { na: kamSaHodi(p), potvrdene: p.potvrdene }])) : null;
	return songs(null, ids, chords).map((s) => ({ ...s, sources: chords ? sourcesOf(s.id) : [], hodiSa: kam?.get(s.id) ?? null, notes: notesOf(s.id) }));
}

/** Prehľad: the programmes, the songbooks and what changed lately. */
export function managerPage() {
	const programmes = zoznamProgramov(), ids = new Set(programmes.map((p) => p.id));
	const books = songbooks().filter((b) => !ids.has(b.id)), kam = kamPatria([...books, ...programmes].map((b) => b.id));
	return { books: books.map((b) => ({ ...b, kam: kam.get(b.id) ?? null })), programy: programmes.map((p) => ({ ...p, kam: kam.get(p.id) ?? null })), days: feed(5) };
}

export function frame(): Frame {
	// the programme of a Mass or of worship is a songbook too; a month after its day the phone lets it go
	const p = programy(), since = plusDni(dnes(), -30);
	const books = songbooks().filter((b) => b.public && !((p.get(b.id)?.den ?? '9') < since)), kam = kamPatria(books.map((b) => b.id));
	return {
		categories: categories(null), facets: facets(null), manager: managerPage(), preview: previewSong()?.id ?? null,
		books: books.flatMap(({ id }) => {
			const b = songbook(id, null);
			return b ? [{ ...b, chapters: b.chapters.map((c) => ({ name: c.name, songs: c.songs.map((s) => s.id) })), keys: songbookKeys(id), kam: kam.get(id) ?? null, program: program(id, null) }] : [];
		})
	};
}

const hash = (x: unknown) => crypto.createHash('sha1').update(JSON.stringify(x)).digest('base64url').slice(0, 8);
// every file the songbook is made from; the day too, the programmes are sorted by it
const FILES = [dbFile, ...['song-notes', 'zaradenie', 'programy', 'songbook-keys', 'song-sources', 'spolocenstva'].map((f) => path.join(path.dirname(dbFile), `${f}.json`))];
type Version = { stamp: string; v: string; songs: [number, string][]; frame: Frame };
const last = new Map<boolean, Version>();
/** Whether this person's phone has the chords. */
export const hasChords = (user: User | null) => !!user || !SITE.hostTexty;

/** The version of the whole songbook and of each song, worked out again only after something was saved. */
function versions(chords: boolean): Version {
	const stamp = [FORMAT, dnes(), ...FILES.map(stampOf)].join('|');
	let now = last.get(chords);
	if (now?.stamp !== stamp) {
		const list = wholeSongs(undefined, chords).map((s): [number, string] => [s.id, hash(s)]), f = frame();
		now = { stamp, v: hash([FORMAT, list, f]), songs: list, frame: f };
		last.set(chords, now);
	}
	return now;
}

/** The version alone: goes with every batch of songs, so the phone sees when they are newer than its list. */
export const songbookVersion = (chords: boolean) => versions(chords).v;

function me(user: User | null): Me | null {
	if (!user) return null;
	return {
		name: user.name, part: defaultPart(myInstruments(user.id)), admin: user.admin, seesPrivate: seesPrivate(user),
		songs: user.admin ? [] : all<{ id: number }>('SELECT id FROM songs WHERE public = 1 AND owner_id = ?', user.id).map((s) => s.id),
		books: user.admin ? [] : all<{ id: number; owner_id: number | null }>('SELECT id, owner_id FROM songbooks WHERE public = 1').filter((b) => upraviSpevnik(user, b.owner_id, b.id)).map((b) => b.id),
		checks: queue(user)
	};
}

/** What the phone asks at every opening: the version, who is signed in, and when it has another version, what to download. */
export function state(user: User | null, has: string | null): State {
	const { v, songs, frame } = versions(hasChords(user));
	return { v, me: me(user), ...(has === v ? {} : { songs, frame }) };
}

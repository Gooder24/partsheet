import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { offlineList } from '#lib/server/songs.ts';
import { notesChanged } from '#lib/server/songNotes.ts';
import { songbook, songbooks } from '#lib/server/manager.ts';
import { songbookKeys } from '#lib/server/songbookKeys.ts';

// What the service worker keeps in the phone: every song with the time it last changed, so it re-downloads only those.
// Only public songs: the worker downloads the pages signed out (service-worker/index.ts), so a private one would 404.
// A song whose notes changed counts as changed: its tempo is on its pages and in the search index.
// Every public songbook too, changed also when a key it plays a song in was saved, with its songs: each is kept also as
// opened from the songbook.
export const GET: RequestHandler = () => {
	const notes = notesChanged();
	const songs = offlineList(null).map(([id, modified]) => [id, notes.has(id) ? `${modified} ${notes.get(id)}` : modified]);
	const books = songbooks().filter((b) => b.public).map((b) => [b.id, `${b.modified} ${JSON.stringify(songbookKeys(b.id))}`,
		[...new Set(songbook(b.id, null)?.chapters.flatMap((c) => c.songs.map((s) => s.id)) ?? [])]]);
	return json({ songs, books }, { headers: { 'cache-control': 'no-store' } });
};

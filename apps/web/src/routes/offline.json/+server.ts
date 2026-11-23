import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { offlineList } from '#lib/server/songs.ts';
import { notesChanged } from '#lib/server/songNotes.ts';

// What the service worker keeps in the phone: every song with the time it last changed, so it re-downloads only those.
// Only public songs: the worker downloads the pages signed out (service-worker/index.ts), so a private one would 404.
// A song whose notes changed counts as changed: its tempo is on its pages and in the search index.
export const GET: RequestHandler = () => {
	const notes = notesChanged();
	const songs = offlineList(null).map(([id, modified]) => [id, notes.has(id) ? `${modified} ${notes.get(id)}` : modified]);
	return json({ songs }, { headers: { 'cache-control': 'no-store' } });
};

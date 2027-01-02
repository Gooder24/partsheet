import { json } from '@sveltejs/kit';
import { libraryPage } from '#lib/server/songs.ts';
import type { RequestHandler } from './$types';

// The library page's data; the page loads it through [mode=song]/+page.ts. A phone with the songbook answers it itself.
// ?prve=6: only the names of the first songs found, for a list under a search field (premietanie/[kod])
export const GET: RequestHandler = ({ url, locals }) => {
	const all = libraryPage(url, locals.user), first = Number(url.searchParams.get('prve'));
	return json(first > 0 ? { songs: all.songs.slice(0, first).map(({ id, title, artist }) => ({ id, title, artist })) } : all);
};

import { error } from '@sveltejs/kit';
import { songbookSheets } from '#lib/server/manager.ts';
import type { PageServerLoad } from './$types';

// ?mod=chords: with chords; otherwise the words only. ?poradie=spevnik keeps the songbook's order, otherwise
// the page reorders the songs to fill the pages
export const load: PageServerLoad = ({ params, url, locals, setHeaders }) => {
	const book = songbookSheets(params.id, locals.user);
	if (!book) error(404, 'Taký spevník nemáme.');
	// with a private song in it the phone keeps no copy (service-worker/index.ts)
	if (book.private) setHeaders({ 'x-partsheet-private': 'list' });
	return { book, chords: url.searchParams.get('mod') === 'chords', keep: url.searchParams.get('poradie') === 'spevnik' };
};

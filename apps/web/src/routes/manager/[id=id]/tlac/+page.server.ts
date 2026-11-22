import { error } from '@sveltejs/kit';
import { songbookSheets } from '#lib/server/manager.ts';
import type { PageServerLoad } from './$types';

// ?mod=chords: with chords; otherwise the words only. ?poradie=spevnik keeps the songbook's order, otherwise
// the page reorders the songs to fill the pages
export const load: PageServerLoad = ({ params, url, locals }) => {
	const book = songbookSheets(params.id, locals.user);
	if (!book) error(404, 'Taký spevník nemáme.');
	return { book, chords: url.searchParams.get('mod') === 'chords', keep: url.searchParams.get('poradie') === 'spevnik' };
};

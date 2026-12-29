import { error } from '@sveltejs/kit';
import { songbookSheets } from '#lib/server/manager.ts';
import { program } from '#lib/server/program.ts';
import type { PageServerLoad } from './$types';

// ?mod=chords: with chords; otherwise the words only. ?poradie=spevnik keeps the songbook's order, otherwise
// the page reorders the songs to fill the pages. A programme of a Mass or of worship always goes in its own order, with
// its prayers, hymn numbers and silence between the songs
export const load: PageServerLoad = ({ params, url, locals, setHeaders }) => {
	const book = songbookSheets(params.id, locals.user);
	if (!book) error(404, 'Taký spevník nemáme.');
	// with a private song in it the phone keeps no copy (service-worker/index.ts)
	if (book.private) setHeaders({ 'x-partsheet-private': '1' });
	const polozky = program(params.id, locals.user)?.polozky ?? null;
	return { book, polozky, chords: url.searchParams.get('mod') === 'chords', lenPiesne: url.searchParams.get('co') === 'piesne', keep: !!polozky || url.searchParams.get('poradie') === 'spevnik' };
};

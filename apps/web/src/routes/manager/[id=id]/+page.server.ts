import { error } from '@sveltejs/kit';
import { songbook } from '#lib/server/manager.ts';
import { kamPatri, upraviSpevnik } from '#lib/server/spolocenstva.ts';
import { program } from '#lib/server/program.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params, locals, setHeaders }) => {
	const book = songbook(params.id, locals.user);
	if (!book) error(404, 'Taký spevník nemáme.');
	// with a private song in it the phone keeps no copy (service-worker/index.ts)
	if (book.chapters.some((c) => c.songs.some((s) => !s.public))) setHeaders({ 'x-partsheet-private': 'list' });
	// its owner and the admins save the keys its songs are played in
	const kam = kamPatri(book.id);
	return { book, kam, editable: upraviSpevnik(locals.user, book.ownerId, book.id), program: program(params.id, locals.user) };
};

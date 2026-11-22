import { error } from '@sveltejs/kit';
import { songbook } from '#lib/server/manager.ts';
import { canEdit } from '#lib/server/auth.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params, locals }) => {
	const book = songbook(params.id, locals.user);
	if (!book) error(404, 'Taký spevník nemáme.');
	// its owner and the admins save the keys its songs are played in
	return { book, editable: canEdit(locals.user, book.ownerId) };
};

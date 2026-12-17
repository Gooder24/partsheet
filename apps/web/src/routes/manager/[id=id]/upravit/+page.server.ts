import { error, fail, redirect } from '@sveltejs/kit';
import { canEdit } from '#lib/server/auth.ts';
import { all } from '#lib/server/db.ts';
import { programy } from '#lib/server/programStore.ts';
import { cleanSongbook, removeSongbook, saveSongbook, songbookForEdit } from '#lib/server/songbookEdit.ts';
import type { Actions, PageServerLoad } from './$types';

function allowed(locals: App.Locals, url: URL, id: number) {
	const book = songbookForEdit(id);
	if (!book) error(404, 'Taký spevník nemáme.');
	if (!locals.user) redirect(303, `/prihlasenie?spat=${encodeURIComponent(url.pathname)}`);
	if (!canEdit(locals.user, book.ownerId)) error(403, 'Spevník mení len ten, kto ho spravuje, alebo správca.');
	return { book, user: locals.user };
}

export const load: PageServerLoad = ({ params, locals, url }) => {
	// a programme has an editor of its own, which keeps its prayers and its day
	if (programy().has(params.id)) redirect(303, `/manager/${params.id}/program`);
	const { book } = allowed(locals, url, params.id);
	const ids = [...new Set(book.edit.chapters.flatMap((c) => c.songs))];
	// titles of the songs already in, also private ones of others, so the list says what each row is
	const known = Object.fromEntries((ids.length ? all<{ id: number; title: string; artist: string | null }>(
		`SELECT id, title, artist FROM songs WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids) : []).map((s) => [s.id, { title: s.title, artist: s.artist }]));
	return { id: book.id, book: book.edit, known, hidden: book.hidden };
};

export const actions: Actions = {
	ulozit: async ({ params, locals, url, request }) => {
		const { user } = allowed(locals, url, params.id);
		if (programy().has(params.id)) redirect(303, `/manager/${params.id}/program`);
		const edit = cleanSongbook(await request.formData());
		if (typeof edit === 'string') return fail(400, { error: edit });
		saveSongbook(user, edit, params.id);
		redirect(303, `/manager/${params.id}`);
	},
	odstranit: async ({ params, locals, url }) => {
		const { user } = allowed(locals, url, params.id);
		removeSongbook(user, params.id);
		redirect(303, '/manager');
	}
};

import { error, fail, redirect } from '@sveltejs/kit';
import { all } from '#lib/server/db.ts';
import { programy } from '#lib/server/programStore.ts';
import { cleanSongbook, removeSongbook, saveSongbook, songbookForEdit } from '#lib/server/songbookEdit.ts';
import { spevnikZmeneny } from '#lib/server/premietanie.ts';
import { cleanKam, odstraniSpevnik, ulozKam, upraviSpevnik, vyber } from '#lib/server/spolocenstva.ts';
import type { Actions, PageServerLoad } from './$types';

function allowed(locals: App.Locals, url: URL, id: number) {
	const book = songbookForEdit(id);
	if (!book) error(404, 'Taký spevník nemáme.');
	if (!locals.user) redirect(303, `/prihlasenie?spat=${encodeURIComponent(url.pathname)}`);
	if (!upraviSpevnik(locals.user, book.ownerId, id)) error(403, 'Spevník mení len jeho spoločenstvo, ten, kto ho spravuje, alebo správca.');
	return { book, user: locals.user };
}

export const load: PageServerLoad = ({ params, locals, url }) => {
	// a programme has an editor of its own, which keeps its prayers and its day
	if (programy().has(params.id)) redirect(303, `/manager/${params.id}/program`);
	const { book, user } = allowed(locals, url, params.id);
	const ids = [...new Set(book.edit.chapters.flatMap((c) => c.songs))];
	// titles of the songs already in, also private ones of others, so the list says what each row is
	const known = Object.fromEntries((ids.length ? all<{ id: number; title: string; artist: string | null }>(
		`SELECT id, title, artist FROM songs WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids) : []).map((s) => [s.id, { title: s.title, artist: s.artist }]));
	const kde = vyber(user, params.id);
	return { id: book.id, book: book.edit, known, hidden: book.hidden, kde, bez: kde.spolocenstvo === null, odstrani: odstraniSpevnik(user, book.ownerId, params.id) };
};

export const actions: Actions = {
	ulozit: async ({ params, locals, url, request }) => {
		const { user } = allowed(locals, url, params.id);
		if (programy().has(params.id)) redirect(303, `/manager/${params.id}/program`);
		const form = await request.formData();
		const edit = cleanSongbook(form), kam = cleanKam(form, user, params.id);
		if (typeof edit === 'string') return fail(400, { error: edit });
		if (typeof kam === 'string') return fail(400, { error: kam });
		saveSongbook(user, edit, params.id);
		ulozKam(user, kam, params.id);
		spevnikZmeneny(params.id);
		redirect(303, `/manager/${params.id}`);
	},
	odstranit: async ({ params, locals, url }) => {
		const { book, user } = allowed(locals, url, params.id);
		if (!odstraniSpevnik(user, book.ownerId, params.id)) error(403, 'Spevník odstráni len ten, kto ho založil, alebo kto spravuje spoločenstvo.');
		removeSongbook(user, params.id);
		redirect(303, '/manager');
	}
};

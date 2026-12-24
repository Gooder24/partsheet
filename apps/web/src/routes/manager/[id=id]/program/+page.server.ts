import { error, fail, redirect } from '@sveltejs/kit';
import { cleanProgram, prePripravu, program, ulozProgram } from '#lib/server/program.ts';
import { removeSongbook } from '#lib/server/songbookEdit.ts';
import { spevnikZmeneny } from '#lib/server/premietanie.ts';
import { cleanKam, odstraniSpevnik, ulozKam, upraviSpevnik, vyber } from '#lib/server/spolocenstva.ts';
import type { Actions, PageServerLoad } from './$types';

function allowed(locals: App.Locals, url: URL, id: number) {
	const p = program(id, locals.user);
	if (!p) error(404, 'Taký program nemáme.');
	if (!locals.user) redirect(303, `/prihlasenie?spat=${encodeURIComponent(url.pathname)}`);
	if (!upraviSpevnik(locals.user, p.ownerId, id)) error(403, 'Program mení len jeho spoločenstvo, ten, kto ho spravuje, alebo správca.');
	return { p, user: locals.user };
}

export const load: PageServerLoad = ({ params, locals, url }) => {
	const { p, user } = allowed(locals, url, params.id);
	const kde = vyber(user, params.id);
	return { program: p, ...prePripravu(user, params.id), kde, bez: kde.spolocenstvo === null, odstrani: odstraniSpevnik(user, p.ownerId, params.id) };
};

export const actions: Actions = {
	ulozit: async ({ params, locals, url, request }) => {
		const { user } = allowed(locals, url, params.id);
		const form = await request.formData();
		const edit = cleanProgram(form, user, params.id), kam = cleanKam(form, user, params.id);
		if (typeof edit === 'string') return fail(400, { error: edit });
		if (typeof kam === 'string') return fail(400, { error: kam });
		ulozProgram(user, edit, params.id);
		ulozKam(user, kam, params.id);
		spevnikZmeneny(params.id);
		redirect(303, `/manager/${params.id}`);
	},
	odstranit: async ({ params, locals, url }) => {
		const { p, user } = allowed(locals, url, params.id);
		if (!odstraniSpevnik(user, p.ownerId, params.id)) error(403, 'Program odstráni len ten, kto ho založil, alebo kto spravuje spoločenstvo.');
		removeSongbook(user, params.id);
		redirect(303, '/manager');
	}
};

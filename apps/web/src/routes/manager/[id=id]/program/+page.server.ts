import { error, fail, redirect } from '@sveltejs/kit';
import { canEdit } from '#lib/server/auth.ts';
import { cleanProgram, odstranProgram, prePripravu, program, ulozProgram } from '#lib/server/program.ts';
import type { Actions, PageServerLoad } from './$types';

function allowed(locals: App.Locals, url: URL, id: number) {
	const p = program(id, locals.user);
	if (!p) error(404, 'Taký program nemáme.');
	if (!locals.user) redirect(303, `/prihlasenie?spat=${encodeURIComponent(url.pathname)}`);
	if (!canEdit(locals.user, p.ownerId)) error(403, 'Program mení len ten, kto ho spravuje, alebo správca.');
	return { p, user: locals.user };
}

export const load: PageServerLoad = ({ params, locals, url }) => {
	const { p, user } = allowed(locals, url, params.id);
	return { program: p, ...prePripravu(user, params.id) };
};

export const actions: Actions = {
	ulozit: async ({ params, locals, url, request }) => {
		const { user } = allowed(locals, url, params.id);
		const edit = cleanProgram(await request.formData(), user, params.id);
		if (typeof edit === 'string') return fail(400, { error: edit });
		ulozProgram(user, edit, params.id);
		redirect(303, `/manager/${params.id}`);
	},
	odstranit: async ({ params, locals, url }) => {
		const { user } = allowed(locals, url, params.id);
		odstranProgram(user, params.id);
		redirect(303, '/manager');
	}
};

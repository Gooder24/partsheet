import { fail, redirect } from '@sveltejs/kit';
import { cleanProgram, prePripravu, ulozProgram } from '#lib/server/program.ts';
import type { Actions, PageServerLoad } from './$types';

// anyone signed in may put a programme together; it is theirs to change afterwards
export const load: PageServerLoad = ({ locals, url }) => {
	if (!locals.user) redirect(303, `/prihlasenie?spat=${encodeURIComponent(url.pathname)}`);
	return prePripravu(locals.user);
};

export const actions: Actions = {
	default: async ({ locals, url, request }) => {
		if (!locals.user) redirect(303, `/prihlasenie?spat=${encodeURIComponent(url.pathname)}`);
		const edit = cleanProgram(await request.formData(), locals.user);
		if (typeof edit === 'string') return fail(400, { error: edit });
		redirect(303, `/manager/${ulozProgram(locals.user, edit)}`);
	}
};

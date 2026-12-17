import { fail, redirect } from '@sveltejs/kit';
import { cleanProgram, prePripravu, ulozProgram } from '#lib/server/program.ts';
import { spevnikZmeneny } from '#lib/server/premietanie.ts';
import { cleanKam, ulozKam, vyber } from '#lib/server/spolocenstva.ts';
import type { Actions, PageServerLoad } from './$types';

// anyone signed in may put a programme together; it is theirs to change afterwards
export const load: PageServerLoad = ({ locals, url }) => {
	if (!locals.user) redirect(303, `/prihlasenie?spat=${encodeURIComponent(url.pathname)}`);
	return { ...prePripravu(locals.user), kde: vyber(locals.user) };
};

export const actions: Actions = {
	default: async ({ locals, url, request }) => {
		if (!locals.user) redirect(303, `/prihlasenie?spat=${encodeURIComponent(url.pathname)}`);
		const form = await request.formData();
		const edit = cleanProgram(form, locals.user), kam = cleanKam(form, locals.user);
		if (typeof edit === 'string') return fail(400, { error: edit });
		if (typeof kam === 'string') return fail(400, { error: kam });
		const id = ulozProgram(locals.user, edit);
		ulozKam(locals.user, kam, id);
		spevnikZmeneny(id);
		redirect(303, `/manager/${id}`);
	}
};

import { fail, redirect } from '@sveltejs/kit';
import { cleanEdit, editChoices, saveSong } from '#lib/server/edit.ts';
import type { Actions, PageServerLoad } from './$types';

// anyone signed in may add a song; it is theirs to edit afterwards
export const load: PageServerLoad = ({ locals, url }) => {
	if (!locals.user) redirect(303, `/prihlasenie?spat=${encodeURIComponent(url.pathname)}`);
	return { choices: editChoices(), category: process.env.SPEVNIK_CATEGORY ?? 'Duchovné' };
};

export const actions: Actions = {
	default: async ({ params, locals, url, request }) => {
		if (!locals.user) redirect(303, `/prihlasenie?spat=${encodeURIComponent(url.pathname)}`);
		const edit = cleanEdit(await request.formData());
		if (typeof edit === 'string') return fail(400, { error: edit });
		redirect(303, `/${params.mode}/song/${saveSong(locals.user, edit)}`);
	}
};

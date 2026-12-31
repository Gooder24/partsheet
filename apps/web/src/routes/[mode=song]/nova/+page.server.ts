import { fail, redirect } from '@sveltejs/kit';
import { cleanEdit, editChoices, saveSong } from '#lib/server/edit.ts';
import { naPridanie, zaradPiesen } from '#lib/server/zoznam.ts';
import { dalsiPokus } from '#lib/server/ucty.ts';
import { ulozSPiesnou } from '#lib/server/zaradenie.ts';
import { SITE } from '#lib/web.ts';
import type { Actions, PageServerLoad } from './$types';

// anyone signed in may add a song; it is theirs to edit afterwards. ?zoznam=<key>: a row of /zoznam, filled in
export const load: PageServerLoad = ({ locals, url }) => {
	if (!locals.user) redirect(303, `/prihlasenie?spat=${encodeURIComponent(url.pathname + url.search)}`);
	return { zoznam: naPridanie(locals.user, url.searchParams.get('zoznam')), choices: editChoices(), category: process.env.SPEVNIK_CATEGORY ?? SITE.kategoria };
};

export const actions: Actions = {
	default: async ({ params, locals, url, request }) => {
		if (!locals.user) redirect(303, `/prihlasenie?spat=${encodeURIComponent(url.pathname)}`);
		const form = await request.formData(), edit = cleanEdit(form);
		if (typeof edit === 'string') return fail(400, { error: edit });
		const plno = dalsiPokus(locals.user);
		if (plno) return fail(429, { error: plno });
		const id = saveSong(locals.user, edit);
		ulozSPiesnou(locals.user, id, form);
		const key = url.searchParams.get('zoznam');
		if (key) zaradPiesen(locals.user, key, id, true);
		redirect(303, `/${params.mode}/song/${id}`);
	}
};

import { fail, redirect } from '@sveltejs/kit';
import { prehlad, zalozMiesto, zalozSpolocenstvo } from '#lib/server/spolocenstva.ts';
import type { Actions, PageServerLoad } from './$types';

// Every community and every place. Anyone may look, whoever is signed in makes a new one.
export const load: PageServerLoad = ({ locals }) => prehlad(locals.user);

const spat = '/prihlasenie?spat=/spolocenstva';
export const actions: Actions = {
	spolocenstvo: async ({ request, locals }) => {
		if (!locals.user) redirect(303, spat);
		const f = await request.formData(), id = zalozSpolocenstvo(locals.user, f.get('meno'), f.get('popis'));
		if (typeof id === 'string') return fail(400, { co: 'spolocenstvo', meno: String(f.get('meno') ?? ''), error: id });
		redirect(303, `/spolocenstva/${id}`);
	},
	miesto: async ({ request, locals }) => {
		if (!locals.user) redirect(303, spat);
		const f = await request.formData(), id = zalozMiesto(locals.user, f.get('meno'), f.get('druh'), f.get('adresa'));
		if (typeof id === 'string') return fail(400, { co: 'miesto', meno: String(f.get('meno') ?? ''), error: id });
		redirect(303, `/miesta/${id}`);
	}
};

import { error, redirect } from '@sveltejs/kit';
import { jeClen, podlaPozvanky, prijmiPozvanku } from '#lib/server/spolocenstva.ts';
import type { Actions, PageServerLoad } from './$types';

// The link a community sends to its people: whoever opens it and is signed in joins with one press.
export const load: PageServerLoad = ({ params, locals }) => {
	const s = podlaPozvanky(params.kod);
	if (!s) error(404, 'Táto pozvánka už neplatí. Vypýtaj si novú.');
	if (jeClen(s, locals.user)) redirect(303, `/spolocenstva/${s.id}`);
	return { meno: s.meno, popis: s.popis };
};
export const actions: Actions = {
	default: ({ params, locals, url }) => {
		if (!locals.user) redirect(303, `/prihlasenie?spat=${encodeURIComponent(url.pathname)}`);
		const id = prijmiPozvanku(params.kod, locals.user);
		if (!id) error(404, 'Táto pozvánka už neplatí. Vypýtaj si novú.');
		redirect(303, `/spolocenstva/${id}`);
	}
};

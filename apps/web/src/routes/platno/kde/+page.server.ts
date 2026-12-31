import { fail } from '@sveltejs/kit';
import { platnoMiesta, premietacMiesta } from '#lib/server/premietanie.ts';
import { vyber } from '#lib/server/spolocenstva.ts';
import type { Actions, PageServerLoad } from './$types';

// Where does this device project? Asked when a projector is plugged into the notebook. The page is kept in the device
// (service-worker/index.ts), so it also asks in a church where the hotspot is not on yet; that is why whoever is not
// signed in gets it too, with the way to sign in, and is not sent away.
export const load: PageServerLoad = ({ locals }) => ({
	miesta: locals.user ? vyber(locals.user).miesta.map(({ id, meno }) => {
		const p = premietacMiesta(id);
		return { id, meno, kod: p?.kod ?? null, from: p?.from ?? null, piesni: p?.piesni ?? 0 };
	}) : []
});

export const actions: Actions = {
	// a place where nobody projected yet gets its plátno
	pripravit: async ({ request, locals }) => {
		const kod = locals.user ? platnoMiesta(Number((await request.formData()).get('id')), locals.user) : null;
		return kod ? { kod } : fail(400);
	}
};

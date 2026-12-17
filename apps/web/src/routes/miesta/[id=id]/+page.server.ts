import { error, fail, redirect } from '@sveltejs/kit';
import { cleanCode, dajMiestu, miestoZmenene, platnoMiesta, premietacMiesta } from '#lib/server/premietanie.ts';
import { miesto, spevnikyKde, upraviMiesto, upravMiesto, zrusMiesto } from '#lib/server/spolocenstva.ts';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

// One place: what is sung there for everyone, its projector for whoever is signed in.
export const load: PageServerLoad = ({ params, locals, url }) => {
	const m = miesto(params.id);
	if (!m) error(404, 'Také miesto nemáme.');
	return {
		id: m.id, meno: m.meno, druh: m.druh, adresa: m.adresa, upravi: upraviMiesto(m, locals.user), zrusi: !!locals.user && (locals.user.admin || m.vytvoril === locals.user.id),
		premietac: locals.user ? premietacMiesta(m.id) : null, spevniky: spevnikyKde({ miesto: m.id }), host: url.host
	};
};

function kto({ locals, url }: RequestEvent) {
	if (!locals.user) redirect(303, `/prihlasenie?spat=${encodeURIComponent(url.pathname)}`);
	return locals.user;
}
export const actions: Actions = {
	// this very device projects here from now on
	premietat: (e) => {
		const kod = platnoMiesta(e.params.id, kto(e));
		if (!kod) error(404, 'Také miesto nemáme.');
		redirect(303, `/platno/${kod}?premietac=1`);
	},
	// the plátno is made ready, so its address and the controller are there before any device projects
	pripravit: (e) => { platnoMiesta(e.params.id, kto(e)); },
	// another screen, which shows its code
	obrazovka: async (e) => {
		const user = kto(e), typed = String((await e.request.formData()).get('kod') ?? ''), kod = cleanCode(typed);
		const problem = kod ? dajMiestu(kod, e.params.id, user) : 'Kód má šesť znakov, tak ako ho ukazuje obrazovka.';
		if (problem) return fail(400, { co: 'obrazovka', kod: typed, error: problem });
		return { co: 'obrazovka', kod: '', error: '' };
	},
	upravit: async (e) => {
		const user = kto(e), f = await e.request.formData(), problem = upravMiesto(e.params.id, user, f.get('meno'), f.get('druh'), f.get('adresa'));
		if (problem) return fail(400, { co: 'upravit', kod: '', error: problem });
		const m = miesto(e.params.id);
		miestoZmenene(m?.platno ?? null, m?.meno ?? null);
		return { co: 'upravit', kod: '', error: '' };
	},
	zrusit: (e) => {
		const user = kto(e), platno = miesto(e.params.id)?.platno ?? null, problem = zrusMiesto(e.params.id, user);
		if (problem) return fail(400, { co: 'upravit', kod: '', error: problem });
		miestoZmenene(platno, null);
		redirect(303, '/spolocenstva');
	}
};

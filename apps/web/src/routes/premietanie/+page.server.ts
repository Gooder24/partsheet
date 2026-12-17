import { fail, redirect } from '@sveltejs/kit';
import { claim, cleanCode, dajMiestu, platnoMiesta, premietacMiesta, screensOf } from '#lib/server/premietanie.ts';
import { kamPatri, vyber } from '#lib/server/spolocenstva.ts';
import type { Actions, PageServerLoad } from './$types';

// Premietanie: the screens someone runs, and taking over a new one by the code it shows.
// ?spevnik=<id> comes from a songbook's Premietať: the screen picked here starts with that songbook as its program.
export const load: PageServerLoad = ({ locals, url }) => {
	if (!locals.user) redirect(303, `/prihlasenie?spat=${encodeURIComponent(url.pathname + url.search)}`);
	const book = Number(url.searchParams.get('spevnik')) || null;
	// a songbook that has its place goes right to the place's projector, unless someone wants another one (?ine)
	const kam = book ? kamPatri(book) : null, doma = kam?.miesto && !url.searchParams.has('ine') ? platnoMiesta(kam.miesto.id, locals.user) : null;
	if (doma) redirect(303, `/premietanie/${doma}?spevnik=${book}`);
	const { miesta } = vyber(locals.user);
	return { screens: screensOf(locals.user), miesta: miesta.map((m) => ({ ...m, premietac: premietacMiesta(m.id) })), book, host: url.host };
};

export const actions: Actions = {
	// the controller of a place: its plátno is made when nobody needed it before
	miesto: async ({ request, locals, url }) => {
		if (!locals.user) redirect(303, '/prihlasenie?spat=/premietanie');
		const kod = platnoMiesta(Number((await request.formData()).get('id')), locals.user), book = Number(url.searchParams.get('spevnik')) || null;
		redirect(303, kod ? `/premietanie/${kod}${book ? `?spevnik=${book}` : ''}` : '/premietanie');
	},
	pridat: async ({ request, locals, url }) => {
		if (!locals.user) return fail(401, { kod: '', name: '', error: 'Najprv sa prihlás.' });
		const form = await request.formData();
		const typed = String(form.get('kod') ?? '');
		const name = String(form.get('name') ?? '');
		const kod = cleanCode(typed);
		if (!kod) return fail(400, { kod: typed, name, error: 'Kód má šesť znakov, tak ako ho ukazuje obrazovka.' });
		const book = Number(url.searchParams.get('spevnik')) || null, miesto = Number(form.get('miesto')) || null;
		const problem = miesto ? dajMiestu(kod, miesto, locals.user) : claim(kod, locals.user, name);
		if (problem) return fail(404, { kod: typed, name, error: problem });
		redirect(303, `/premietanie/${miesto ? platnoMiesta(miesto, locals.user) : kod}${book ? `?spevnik=${book}` : ''}`);
	}
};

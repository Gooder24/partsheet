import { fail, redirect } from '@sveltejs/kit';
import type { User } from '#lib/server/auth.ts';
import { setChecked } from '#lib/server/edit.ts';
import { dajVerdikt, dalsiaNaOverenie, detail, doplnOdkaz, filterZ, nahodnaNaPocuvanie, pas, priradClena, spoj, zacniPocuvat, zmenPoznamku, zmenStav, zoznam, type Chyba } from '#lib/server/zoznam.ts';
import { isStav } from '#lib/zoznam.ts';
import { SITE } from '#lib/web.ts';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

// anyone may look, filter and play; what changes the catalogue is for someone signed in
export const load: PageServerLoad = ({ locals, url, setHeaders }) => {
	if (!SITE.duchovne) redirect(307, '/');
	// the page differs with who is signed in and changes under many hands
	setHeaders({ 'cache-control': 'private, no-store' });
	const f = filterZ(url.searchParams, locals.user);
	const z = zoznam(locals.user, f);
	const vybrana = f.p ? detail(locals.user, f.p) : null;
	return {
		f, ...z, pas: pas(locals.user), vybrana: !!vybrana,
		// a wide screen always has a song open beside the list
		detail: vybrana ?? (z.riadky[0] ? detail(locals.user, z.riadky[0].key) : null)
	};
};

const zmena = (f: (user: User, key: string, form: FormData) => Chyba) => async ({ locals, request, url }: RequestEvent) => {
	if (!locals.user) redirect(303, `/prihlasenie?spat=${encodeURIComponent('/zoznam')}`);
	const form = await request.formData();
	const chyba = f(locals.user, String(form.get('key') ?? ''), form);
	return chyba ? fail(400, { chyba, co: url.search.match(/\/(\w+)/)?.[1] ?? '' }) : { ok: true };
};
const text = (form: FormData, pole: string) => String(form.get(pole) ?? '');

export const actions: Actions = {
	stav: zmena((user, key, form) => {
		const stav = text(form, 'stav');
		return isStav(stav) ? zmenStav(user, key, stav, setChecked) : 'Vyber stav.';
	}),
	clen: zmena((user, key, form) => priradClena(user, key, form.has('ja') ? user.username : form.has('nikto') ? '' : text(form, 'clen'))),
	poznamka: zmena((user, key, form) => zmenPoznamku(user, key, text(form, 'poznamka'))),
	odkaz: zmena((user, key, form) => doplnOdkaz(user, key, text(form, 'odkaz'))),
	spoj: zmena((user, key, form) => spoj(user, key, Math.trunc(Number(text(form, 'piesen'))) || 0)),
	pocuvaj: zmena((user, key) => zacniPocuvat(user, key)),
	verdikt: zmena((user, key, form) => dajVerdikt(user, key, text(form, 'verdikt'))),
	nahodna: async ({ locals }) => {
		if (!locals.user) redirect(303, '/prihlasenie?spat=/zoznam');
		const key = nahodnaNaPocuvanie(locals.user);
		if (!key) return fail(400, { chyba: 'Všetky nahrávky už niekto vypočul.', co: 'nahodna' });
		zacniPocuvat(locals.user, key);
		redirect(303, `/zoznam?p=${encodeURIComponent(key)}`);
	},
	dalsia: async ({ locals }) => {
		if (!locals.user) redirect(303, '/prihlasenie?spat=/zoznam');
		const id = dalsiaNaOverenie(locals.user);
		if (!id) return fail(400, { chyba: 'Na overenie teraz nič nemáš. Overovať môžeš svoje piesne, správca všetky.', co: 'dalsia' });
		redirect(303, `/chords/song/${id}/kontrola`);
	}
};

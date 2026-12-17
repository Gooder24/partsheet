import { error, fail, redirect } from '@sveltejs/kit';
import { jeClen, ludia, nastavSpravcu, novaPozvanka, odist, odoberClena, pridajClena, spevnikyKde, spolocenstvo, spravuje, upravSpolocenstvo, zrusSpolocenstvo } from '#lib/server/spolocenstva.ts';
import type { User } from '#lib/server/auth.ts';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

// One community: its songbooks for everyone, its people and the invitation only for its members.
export const load: PageServerLoad = ({ params, locals, url }) => {
	const s = spolocenstvo(params.id);
	if (!s) error(404, 'Také spoločenstvo nemáme.');
	const clen = jeClen(s, locals.user), smie = spravuje(s, locals.user);
	return {
		id: s.id, meno: s.meno, popis: s.popis, pocet: s.clenovia.length, clen, spravuje: smie, ja: locals.user?.id ?? null,
		ludia: clen || smie ? ludia(s) : null, pozvanka: clen || smie ? `${url.origin}/pozvanka/${s.pozvanka}` : null, spevniky: spevnikyKde({ spolocenstvo: s.id })
	};
};

// each action is one change; a sentence that says why not comes back to the place it was asked from
const akcia = (co: string, fn: (id: number, user: User, f: FormData) => string | null, kam?: string) => async ({ params, locals, request, url }: RequestEvent) => {
	if (!locals.user) redirect(303, `/prihlasenie?spat=${encodeURIComponent(url.pathname)}`);
	const problem = fn(params.id, locals.user, await request.formData());
	if (problem) return fail(400, { co, error: problem });
	if (kam) redirect(303, kam);
	return { co, error: '' };
};
const kto = (f: FormData) => [Number(f.get('kto')), String(f.get('meno') ?? '')] as const;
export const actions: Actions = {
	upravit: akcia('upravit', (id, u, f) => upravSpolocenstvo(id, u, f.get('meno'), f.get('popis'))),
	pridat: akcia('ludia', (id, u, f) => pridajClena(id, u, f.get('koho'))),
	odobrat: akcia('ludia', (id, u, f) => odoberClena(id, u, ...kto(f))),
	spravca: akcia('ludia', (id, u, f) => nastavSpravcu(id, u, ...kto(f), f.get('ano') === '1')),
	pozvanka: akcia('pozvanka', (id, u) => novaPozvanka(id, u)),
	odist: akcia('ludia', (id, u) => odist(id, u), '/spolocenstva'),
	zrusit: akcia('upravit', (id, u) => zrusSpolocenstvo(id, u), '/spolocenstva')
};

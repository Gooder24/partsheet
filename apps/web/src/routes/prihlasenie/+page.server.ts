import { fail, redirect } from '@sveltejs/kit';
import { COOKIE, MAX_AGE, checkPassword, sessionValue } from '#lib/server/auth.ts';
import { spat } from '#lib/server/spat.ts';
import { LEN_CLENOVIA, jeNovy, menoUctu } from '#lib/server/ucty.ts';
import { SITE } from '#lib/web.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, url }) => {
	const back = spat(url);
	// a new account sent here by a page for members: signing in again would only go round
	const lenClenovia = jeNovy(locals.user) && LEN_CLENOVIA.test(new URL(back, url).pathname);
	if (locals.user && !lenClenovia) redirect(303, back);
	return { back, lenClenovia };
};

export const actions: Actions = {
	default: async ({ request, cookies, url }) => {
		const form = await request.formData();
		const username = menoUctu(String(form.get('username') ?? '').trim());
		const password = String(form.get('password') ?? '');
		if (!username || !password) return fail(400, { username, error: 'Napíš meno aj heslo.' });
		const result = await checkPassword(username, password);
		if (result === 'down') return fail(503, { username, error: 'spevnik.mustangy.sk teraz neodpovedá, heslo sa nedá overiť. Skús o chvíľu.' });
		if (result === 'wrong') return fail(400, { username, error: `Nesprávne meno alebo heslo. ${SITE.ucty ? 'Pri účte zo spevnik.mustangy.sk platí to isté ako tam' : 'Je to to isté ako na spevnik.mustangy.sk'}, aj veľké písmená.` });
		if (result === 'unknown') return fail(400, { username, error: SITE.duchovne ? 'Tento účet Partsheet ešte nepozná. Pribudne po najbližšej synchronizácii so starou stránkou.' : `Tento účet ${SITE.v} zatiaľ nie je. Pribudne, keď ho správca pridá.` });
		cookies.set(COOKIE, sessionValue(username), { path: '/', maxAge: MAX_AGE, httpOnly: true, sameSite: 'lax', secure: url.protocol === 'https:' });
		redirect(303, spat(url));
	}
};

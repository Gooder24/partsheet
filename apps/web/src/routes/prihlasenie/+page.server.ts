import { fail, redirect } from '@sveltejs/kit';
import { COOKIE, MAX_AGE, checkPassword, sessionValue } from '#lib/server/auth.ts';
import { SITE } from '#lib/web.ts';
import type { Actions, PageServerLoad } from './$types';

// only a path on this site, so a link cannot send you elsewhere after signing in
// the browser's own URL rules decide (they drop tabs and newlines, read \\ as /), and only the path goes on,
// percent-encoded, so nothing odd reaches the Location header
const back = (url: URL) => {
	const s = url.searchParams.get('spat') ?? '';
	if (!s.startsWith('/')) return '/';
	const to = new URL(s, url.origin);
	return to.origin === url.origin ? to.pathname + to.search + to.hash : '/';
};

export const load: PageServerLoad = ({ locals, url }) => {
	if (locals.user) redirect(303, back(url));
	return { back: back(url) };
};

export const actions: Actions = {
	default: async ({ request, cookies, url }) => {
		const form = await request.formData();
		const username = String(form.get('username') ?? '').trim();
		const password = String(form.get('password') ?? '');
		if (!username || !password) return fail(400, { username, error: 'Napíš meno aj heslo.' });
		const result = await checkPassword(username, password);
		if (result === 'down') return fail(503, { username, error: 'spevnik.mustangy.sk teraz neodpovedá, heslo sa nedá overiť. Skús o chvíľu.' });
		if (result === 'wrong') return fail(400, { username, error: 'Nesprávne meno alebo heslo. Je to to isté ako na spevnik.mustangy.sk, aj veľké písmená.' });
		if (result === 'unknown') return fail(400, { username, error: SITE.duchovne ? 'Tento účet Partsheet ešte nepozná. Pribudne po najbližšej synchronizácii so starou stránkou.' : `Tento účet ${SITE.v} zatiaľ nie je. Pribudne, keď ho správca pridá.` });
		cookies.set(COOKIE, sessionValue(username), { path: '/', maxAge: MAX_AGE, httpOnly: true, sameSite: 'lax', secure: url.protocol === 'https:' });
		redirect(303, back(url));
	}
};

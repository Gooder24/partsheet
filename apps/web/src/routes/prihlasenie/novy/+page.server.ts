import { error, fail, redirect } from '@sveltejs/kit';
import { COOKIE, MAX_AGE, sessionValue } from '#lib/server/auth.ts';
import { spat } from '#lib/server/spat.ts';
import { zalozUcet } from '#lib/server/ucty.ts';
import { SITE } from '#lib/web.ts';
import type { Actions, PageServerLoad } from './$types';

// A new account, signed in at once. Without a page to go back to it opens the import: that is what it is for.
export const load: PageServerLoad = ({ locals, url }) => {
	if (!SITE.ucty) error(404, 'Účet tu pridáva správca.');
	if (locals.user) redirect(303, spat(url, '/chords/import'));
};

export const actions: Actions = {
	default: async ({ request, cookies, url }) => {
		if (!SITE.ucty) error(404, 'Účet tu pridáva správca.');
		const form = await request.formData(), meno = String(form.get('username') ?? '');
		const ucet = zalozUcet(meno, String(form.get('password') ?? ''));
		if (typeof ucet === 'string') return fail(400, { username: meno, error: ucet });
		cookies.set(COOKIE, sessionValue(ucet.username), { path: '/', maxAge: MAX_AGE, httpOnly: true, sameSite: 'lax', secure: url.protocol === 'https:' });
		redirect(303, spat(url, '/chords/import'));
	}
};

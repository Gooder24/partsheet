import { redirect } from '@sveltejs/kit';
import { COOKIE } from '#lib/server/auth.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = () => redirect(303, '/nastavenia');

export const actions: Actions = {
	default: ({ cookies, url }) => {
		cookies.delete(COOKIE, { path: '/', httpOnly: true, sameSite: 'lax', secure: url.protocol === 'https:' });
		redirect(303, '/nastavenia');
	}
};

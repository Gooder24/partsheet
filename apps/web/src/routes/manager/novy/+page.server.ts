import { fail, redirect } from '@sveltejs/kit';
import { cleanSongbook, saveSongbook } from '#lib/server/songbookEdit.ts';
import type { Actions, PageServerLoad } from './$types';

// anyone signed in may make a songbook; it is theirs to change afterwards
export const load: PageServerLoad = ({ locals, url }) => {
	if (!locals.user) redirect(303, `/prihlasenie?spat=${encodeURIComponent(url.pathname)}`);
	return {};
};

export const actions: Actions = {
	default: async ({ locals, url, request }) => {
		if (!locals.user) redirect(303, `/prihlasenie?spat=${encodeURIComponent(url.pathname)}`);
		const edit = cleanSongbook(await request.formData());
		if (typeof edit === 'string') return fail(400, { error: edit });
		redirect(303, `/manager/${saveSongbook(locals.user, edit)}`);
	}
};

import { redirect } from '@sveltejs/kit';
import { editChoices } from '#lib/server/edit.ts';
import type { PageServerLoad } from './$types';

// anyone signed in may import; each song becomes theirs, waiting "na kontrolu"
export const load: PageServerLoad = ({ locals, url }) => {
	if (!locals.user) redirect(303, `/prihlasenie?spat=${encodeURIComponent(url.pathname)}`);
	return { categories: editChoices().categories, defaultCategory: process.env.SPEVNIK_CATEGORY ?? 'Duchovné' };
};

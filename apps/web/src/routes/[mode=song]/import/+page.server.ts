import { redirect } from '@sveltejs/kit';
import { editChoices } from '#lib/server/edit.ts';
import { jeNovy } from '#lib/server/ucty.ts';
import { naPridanie } from '#lib/server/zoznam.ts';
import { SITE } from '#lib/web.ts';
import { ytId, ytOdkaz } from '#lib/zoznam.ts';
import type { PageServerLoad } from './$types';

// anyone signed in may import; each song becomes theirs, waiting "na kontrolu"
// ?url=<YouTube link>&zoznam=<key>: opened from a row of /zoznam, with its recording filled in
export const load: PageServerLoad = ({ locals, url }) => {
	if (!locals.user) redirect(303, `/prihlasenie?spat=${encodeURIComponent(url.pathname + url.search)}`);
	const yt = ytId(url.searchParams.get('url'));
	return {
		novy: jeNovy(locals.user),
		odkaz: yt && ytOdkaz(yt), zoznam: naPridanie(locals.user, url.searchParams.get('zoznam')),
	 categories: editChoices().categories, defaultCategory: process.env.SPEVNIK_CATEGORY ?? SITE.kategoria };
};

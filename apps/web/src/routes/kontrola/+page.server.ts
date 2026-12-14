import { redirect } from '@sveltejs/kit';
import { queue } from '#lib/server/kontrola.ts';
import type { PageServerLoad } from './$types';

// the link to hand out: opens the first song waiting for a check against its recording, or says nothing is left
export const load: PageServerLoad = ({ locals, url }) => {
	if (!locals.user) redirect(303, `/prihlasenie?spat=${encodeURIComponent(url.pathname)}`);
	const first = queue(locals.user)[0];
	if (first) redirect(303, `/chords/song/${first}/kontrola`);
	return {};
};

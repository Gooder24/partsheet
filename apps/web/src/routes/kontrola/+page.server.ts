import { redirect } from '@sveltejs/kit';
import { others, queue } from '#lib/server/kontrola.ts';
import type { PageServerLoad } from './$types';

// the link to hand out: opens the first song whose words the import was not sure of; when none is left, it offers the
// others „bez kontroly“
export const load: PageServerLoad = ({ locals, url }) => {
	if (!locals.user) redirect(303, `/prihlasenie?spat=${encodeURIComponent(url.pathname)}`);
	const first = queue(locals.user)[0];
	if (first) redirect(303, `/chords/song/${first}/kontrola`);
	const rest = others(locals.user);
	return { rest: rest.length, next: rest[0] ?? null };
};

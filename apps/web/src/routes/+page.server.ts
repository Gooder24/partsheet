import { redirect } from '@sveltejs/kit';
import { FIRST, isMode } from '#lib/modes.ts';
import type { PageServerLoad } from './$types';

// / goes back to the last mode, Akordy the first time (FIRST in lib/modes.ts)
export const load: PageServerLoad = ({ cookies }) => {
	const m = cookies.get('mode');
	redirect(307, `/${isMode(m) ? m : FIRST}`);
};

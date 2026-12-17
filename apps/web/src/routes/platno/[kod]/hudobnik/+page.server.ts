import { redirect } from '@sveltejs/kit';
import { cleanCode, screenStav } from '#lib/server/premietanie.ts';
import type { PageServerLoad } from './$types';

// The musicians' page of a plátno. It needs no account, as the plátno itself.
export const load: PageServerLoad = ({ params }) => {
	const kod = cleanCode(params.kod), stav = kod ? screenStav(kod) : null;
	if (!kod || !stav?.claimed) redirect(303, '/premietanie');
	return { kod, name: stav.name };
};

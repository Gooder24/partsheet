import { cleanCode, screenStav } from '#lib/server/premietanie.ts';
import type { PageServerLoad } from './$types';

// The words for a production (vMix, OBS, a computer into an ATEM). Like the screen's page it needs no account.
export const load: PageServerLoad = ({ params }) => {
	const kod = cleanCode(params.kod);
	return { kod: kod ?? params.kod, known: !!(kod && screenStav(kod)) };
};

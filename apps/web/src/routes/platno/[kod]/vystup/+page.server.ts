import { cleanCode, screenStav } from '#lib/server/premietanie.ts';
import { vystupPozadie } from '#lib/vystup.ts';
import type { PageServerLoad } from './$types';

// The words for a production (vMix, OBS, a computer into an ATEM). Like the screen's page it needs no account. The
// layout and the background come from the address, so the very first picture already has them.
export const load: PageServerLoad = ({ params, url }) => {
	const kod = cleanCode(params.kod);
	return { kod: kod ?? params.kod, known: !!(kod && screenStav(kod)),
		ako: url.searchParams.get('ako') === 'plne' ? ('plne' as const) : ('dole' as const), pozadie: vystupPozadie(url.searchParams.get('pozadie')) };
};

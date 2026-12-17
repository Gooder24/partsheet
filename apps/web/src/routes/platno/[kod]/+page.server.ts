import { cleanCode, screenStav } from '#lib/server/premietanie.ts';
import type { PageServerLoad } from './$types';

// The screen's own page. It needs no account: whoever has the code shows what the plátno shows.
export const load: PageServerLoad = ({ params, url }) => {
	const kod = cleanCode(params.kod), stav = kod ? screenStav(kod) : null;
	return { kod: kod ?? params.kod, known: !!stav, name: stav?.name ?? '', host: url.host };
};

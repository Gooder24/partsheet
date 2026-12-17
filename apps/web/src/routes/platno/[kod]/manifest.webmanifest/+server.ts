import { error, json } from '@sveltejs/kit';
import { cleanCode, screenStav } from '#lib/server/premietanie.ts';
import type { RequestHandler } from './$types';

// The plátno of a place saved to a tablet's home screen: an app of its own that opens right on the words, as the
// projector of the place (?premietac).
export const GET: RequestHandler = ({ params }) => {
	const kod = cleanCode(params.kod), stav = kod && screenStav(kod);
	if (!stav) error(404, 'Také plátno nie je.');
	const name = stav.name || 'Plátno';
	return json({
		name: `Premietanie, ${name}`, short_name: name, lang: 'sk', id: `/platno/${kod}`, start_url: `/platno/${kod}?premietac=1`, scope: '/platno/',
		display: 'fullscreen', orientation: 'landscape', background_color: '#000000', theme_color: '#000000',
		icons: [192, 512].map((n) => ({ src: `/icon-${n}.png`, sizes: `${n}x${n}`, type: 'image/png', purpose: 'any maskable' }))
	}, { headers: { 'content-type': 'application/manifest+json', 'cache-control': 'no-cache' } });
};

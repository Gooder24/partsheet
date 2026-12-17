import { error, json } from '@sveltejs/kit';
import { akordyOf } from '#lib/server/premietanie.ts';
import type { RequestHandler } from './$types';

// The program of a plátno with chords, for the musicians' page. Open to whoever has the code, as the words are.
export const GET: RequestHandler = ({ params }) => {
	const akordy = akordyOf(params.kod);
	if (!akordy) error(404, 'Také plátno nie je.');
	return json(akordy, { headers: { 'cache-control': 'no-store' } });
};

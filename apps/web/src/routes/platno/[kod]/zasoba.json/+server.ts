import { error, json } from '@sveltejs/kit';
import { zasobaOf } from '#lib/server/premietanie.ts';
import type { RequestHandler } from './$types';

// Every songbook the plátno of a place can be loaded with, slides included. The device that projects keeps it, so a
// Mass can be picked and projected in a church without a signal.
export const GET: RequestHandler = ({ params }) => {
	const zasoba = zasobaOf(params.kod);
	if (!zasoba) error(404, 'Toto plátno nepatrí miestu.');
	return json(zasoba, { headers: { 'cache-control': 'no-store' } });
};

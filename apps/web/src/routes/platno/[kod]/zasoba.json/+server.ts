import { createHash } from 'node:crypto';
import { error } from '@sveltejs/kit';
import { zasobaOf } from '#lib/server/premietanie.ts';
import type { RequestHandler } from './$types';

// Every songbook the plátno of a place can be loaded with, slides included. The device that projects keeps it, so a
// Mass can be picked and projected in a church without a signal.
export const GET: RequestHandler = ({ params }) => {
	const zasoba = zasobaOf(params.kod);
	if (!zasoba) error(404, 'Toto plátno nepatrí miestu.');
	const body = JSON.stringify(zasoba);
	return new Response(body, { headers: { 'content-type': 'application/json', 'cache-control': 'private, no-cache', etag: `"${createHash('sha1').update(body).digest('base64url')}"` } });
};

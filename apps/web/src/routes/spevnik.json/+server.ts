import { json } from '@sveltejs/kit';
import { songbookVersion, wholeSongs } from '#lib/server/spevnik.ts';
import type { RequestHandler } from './$types';

// Whole public songs for the phone's copy, ?id=1,2,3: the ones it does not have yet or that changed.
export const GET: RequestHandler = ({ url }) => {
	const ids = (url.searchParams.get('id') ?? '').split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 500);
	return json(wholeSongs(ids), { headers: { 'cache-control': 'no-store', 'x-spevnik': songbookVersion() } });
};

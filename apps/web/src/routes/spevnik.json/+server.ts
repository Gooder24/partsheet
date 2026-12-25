import { json } from '@sveltejs/kit';
import { hasChords, songbookVersion, wholeSongs } from '#lib/server/spevnik.ts';
import type { RequestHandler } from './$types';

// Whole public songs for the phone's copy, ?id=1,2,3: the ones it does not have yet or that changed. ?slova=0 leaves out
// the words alone, which the phone works out itself; a service worker from before 24. 12. 2026 does not ask so and needs them.
export const GET: RequestHandler = ({ url, locals }) => {
	const ids = (url.searchParams.get('id') ?? '').split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 500);
	const songs = wholeSongs(ids, hasChords(locals.user));
	return json(url.searchParams.get('slova') === '0' ? songs.map(({ lyrics, ...s }) => s) : songs, { headers: { 'cache-control': 'no-store', 'x-spevnik': songbookVersion(hasChords(locals.user)) } });
};

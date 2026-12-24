import { error } from '@sveltejs/kit';
import type { LibraryPage } from '#lib/server/songs.ts';
import type { PageLoad } from './$types';

// The server searches. In a phone that has the songbook the service worker answers from it (src/service-worker), so a
// search waits for no signal.
export const load: PageLoad = async ({ fetch, url }) => {
	const res = await fetch(`/library.json${url.search}`).catch(() => null);
	if (res?.ok) return (await res.json()) as LibraryPage;
	error(503, 'Bez signálu. Spevník sa do telefónu ešte nestiahol, otvor ho raz so signálom.');
};

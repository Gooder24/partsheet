import { browser } from '$app/env';
import { error } from '@sveltejs/kit';
import { searchOffline } from '#lib/search.ts';
import type { LibraryPage, SearchIndex } from '#lib/server/songs.ts';
import type { PageLoad } from './$types';

// The server searches. Without a signal the phone searches the songbook the service worker keeps (src/service-worker).
export const load: PageLoad = async ({ fetch, url }) => {
	const res = await fetch(`/library.json${url.search}`).catch(() => null);
	if (res?.ok) return (await res.json()) as LibraryPage;
	const index = browser ? await fetch('/search.json').catch(() => null) : null;
	if (index?.ok) return searchOffline((await index.json()) as SearchIndex, url);
	error(503, 'Bez signálu. Spevník sa do telefónu ešte nestiahol, otvor ho raz so signálom.');
};

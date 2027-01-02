import { json } from '@sveltejs/kit';
import { hasChords, songbookVersion, wholeSongs } from '#lib/server/spevnik.ts';
import { encodingOf, stlac } from '#lib/server/stlac.ts';
import type { RequestHandler } from './$types';

// Every new phone asks for the same hundreds of songs, so an answer is put together and compressed once: a full church that
// opens the songbook at one moment would otherwise hold up everything else the server does, the slides too. The version
// is in the key, so after a save nobody gets the songs from before it; the oldest answers go.
const KEPT = 20;
const kept = new Map<string, Promise<{ body: ArrayBuffer; headers: [string, string][] }>>();

// Whole public songs for the phone's copy, ?id=1,2,3: the ones it does not have yet or that changed. ?slova=0 leaves out
// the words alone, which the phone works out itself; a service worker from before 24. 12. 2026 does not ask so and needs them.
export const GET: RequestHandler = async ({ url, locals, request }) => {
	const ids = (url.searchParams.get('id') ?? '').split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 500);
	const chords = hasChords(locals.user), words = url.searchParams.get('slova') !== '0', how = request.method === 'GET' ? encodingOf(request) : null, v = songbookVersion(chords);
	const key = [v, chords, words, how, ids].join('|');
	let answer = kept.get(key);
	if (!answer) {
		const songs = wholeSongs(ids, chords), now = songbookVersion(chords);
		answer = stlac(request, json(words ? songs : songs.map(({ lyrics, ...s }) => s), { headers: { 'cache-control': 'no-store', 'x-spevnik': now } }))
			.then(async (r) => ({ body: await r.arrayBuffer(), headers: [...r.headers] }));
		// not when a script saved something while the songs were read: they could be of either version; nor what came back uncompressed
		if (how && now === v) {
			kept.set(key, answer);
			answer.catch(() => kept.delete(key));
			if (kept.size > KEPT) kept.delete(kept.keys().next().value!);
		}
	}
	const { body, headers } = await answer;
	return new Response(body, { headers });
};

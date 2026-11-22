import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { offlineList } from '#lib/server/songs.ts';

// What the service worker keeps in the phone: every song with the time it last changed, so it re-downloads only those.
// Only public songs: the worker downloads the pages signed out (service-worker/index.ts), so a private one would 404.
export const GET: RequestHandler = () => json({ songs: offlineList(null) }, { headers: { 'cache-control': 'no-store' } });

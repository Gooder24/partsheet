import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { offlineList } from '#lib/server/songs.ts';

// What the service worker keeps in the phone: every song with the time it last changed, so it re-downloads only those.
export const GET: RequestHandler = ({ locals }) => json({ songs: offlineList(locals.user) }, { headers: { 'cache-control': 'no-store' } });

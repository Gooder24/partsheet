import { json } from '@sveltejs/kit';
import { offlineList } from '#lib/server/songs.ts';

// What the service worker keeps in the phone: every song with the time it last changed, so it re-downloads only those.
export const GET = () => json({ songs: offlineList() }, { headers: { 'cache-control': 'no-store' } });

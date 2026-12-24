import { json } from '@sveltejs/kit';
import { state } from '#lib/server/spevnik.ts';
import type { RequestHandler } from './$types';

// The service worker asks this whenever the app is opened: ?v= is the version of the songbook it has. The answer is short
// while nothing changed, otherwise it says which songs the phone needs (/spevnik.json) and brings the rest itself.
export const GET: RequestHandler = ({ url, locals }) => json(state(locals.user, url.searchParams.get('v')), { headers: { 'cache-control': 'private, no-store' } });

import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { searchIndex } from '#lib/server/songs.ts';

// The whole library with lyrics; the service worker keeps it in the phone so search works without a signal.
export const GET: RequestHandler = ({ locals }) => json(searchIndex(locals.user));

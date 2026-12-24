import { json } from '@sveltejs/kit';
import { libraryPage } from '#lib/server/songs.ts';
import type { RequestHandler } from './$types';

// The library page's data; the page loads it through [mode=song]/+page.ts. A phone with the songbook answers it itself.
export const GET: RequestHandler = ({ url, locals }) => json(libraryPage(url, locals.user));

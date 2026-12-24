import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { searchIndex } from '#lib/server/songs.ts';

// The whole library with lyrics, searched by the songbook editor as someone types.
export const GET: RequestHandler = ({ locals }) => json(searchIndex(locals.user));

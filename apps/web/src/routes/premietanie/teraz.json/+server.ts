import { json } from '@sveltejs/kit';
import { terazSaPremieta } from '#lib/server/premietanie.ts';
import type { RequestHandler } from './$types';

// What is being projected right now, for Spevníky, whose page comes from the phone and cannot know it.
export const GET: RequestHandler = ({ locals }) => json(terazSaPremieta(locals.user), { headers: { 'cache-control': 'no-store' } });

import { json } from '@sveltejs/kit';
import { newScreen } from '#lib/server/premietanie.ts';
import type { RequestHandler } from './$types';

// A screen that opens /platno for the first time asks for a code here, shows it and waits to be taken over.
export const POST: RequestHandler = () => json({ kod: newScreen() });

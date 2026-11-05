import { songbooks, feed } from '#lib/server/manager.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = () => ({ books: songbooks(), days: feed(5) });

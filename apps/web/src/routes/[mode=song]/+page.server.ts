import { library, categories } from '#lib/server/songs.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ url }) => {
	const q = url.searchParams.get('q')?.trim() ?? '';
	return { q, ...library(q), categories: categories() };
};

import { songbooks, feed } from '#lib/server/manager.ts';
import { zoznamProgramov } from '#lib/server/program.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = () => {
	const programy = zoznamProgramov(), ids = new Set(programy.map((p) => p.id));
	return { books: songbooks().filter((b) => !ids.has(b.id)), programy, days: feed(5) };
};

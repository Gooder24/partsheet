import { songbooks, feed } from '#lib/server/manager.ts';
import { zoznamProgramov } from '#lib/server/program.ts';
import { kamPatria } from '#lib/server/spolocenstva.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = () => {
	const programy = zoznamProgramov(), ids = new Set(programy.map((p) => p.id));
	const books = songbooks().filter((b) => !ids.has(b.id)), kam = kamPatria([...books, ...programy].map((b) => b.id));
	return { books: books.map((b) => ({ ...b, kam: kam.get(b.id) ?? null })), programy: programy.map((p) => ({ ...p, kam: kam.get(p.id) ?? null })), days: feed(5) };
};

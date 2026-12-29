import { error, json } from '@sveltejs/kit';
import { hladajVBiblii } from '#lib/server/biblia.ts';
import { slovo } from '#lib/server/texty.ts';
import type { RequestHandler } from './$types';

// The Bible for the programme's editor and the controller: ?q= finds a place by its reference or by its words (in the
// translation &preklad=), ?odkaz=
// gives the whole words of one line of a programme (a place in the Bible or a reading of a day).
export const GET: RequestHandler = ({ url, locals }) => {
	if (!locals.user) error(401, 'Na toto sa treba prihlásiť.');
	const odkaz = url.searchParams.get('odkaz');
	if (odkaz === null) return json({ najdene: hladajVBiblii(url.searchParams.get('q') ?? '', url.searchParams.get('preklad') ?? '') });
	const s = slovo(odkaz.slice(0, 200));
	if (!s) error(404, 'Taký text nemáme.');
	return json(s);
};

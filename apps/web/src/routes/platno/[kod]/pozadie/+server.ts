import { error, json } from '@sveltejs/kit';
import { putBackground } from '#lib/server/premietanie.ts';
import type { RequestHandler } from './$types';

// A piece of the picture or video that becomes the screen's background: ?name= the file's name, ?size= its whole
// size, ?at= where this piece starts; the body is the piece itself. Sent by the controller (Vzhľad a obrazovky).
export const POST: RequestHandler = async ({ params, url, request, locals }) => {
	// a plain body, which another site cannot send with the visitor's session
	if (!request.headers.get('content-type')?.startsWith('application/octet-stream')) error(415, 'Pozadie sa posiela ako súbor.');
	const done = putBackground(params.kod, locals.user, url.searchParams.get('name') ?? '', Number(url.searchParams.get('size')), Number(url.searchParams.get('at')),
		new Uint8Array(await request.arrayBuffer()));
	if (typeof done === 'string') error(done === 'Také plátno nie je.' ? 404 : done === 'Na toto sa treba prihlásiť.' ? 401 : 400, done);
	return json(done);
};

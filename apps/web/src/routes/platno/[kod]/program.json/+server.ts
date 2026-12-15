import { error, json } from '@sveltejs/kit';
import { programOf } from '#lib/server/premietanie.ts';
import type { RequestHandler } from './$types';

// The songs of a plátno's program with their slides. The screen keeps a copy, so the clicker by the projector goes
// on when the network does not.
export const GET: RequestHandler = ({ params }) => {
	const program = programOf(params.kod);
	if (!program) error(404, 'Také plátno nie je.');
	return json(program, { headers: { 'cache-control': 'no-store' } });
};

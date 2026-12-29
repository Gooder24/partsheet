import { error, json } from '@sveltejs/kit';
import { citaniaDna, naVyber } from '#lib/server/citania.ts';
import { den } from '#lib/server/kalendar.ts';
import type { RequestHandler } from './$types';

// The readings of a day to choose from (?den=2027-01-03, an evening Mass 2026-12-24v), null when the page of the
// bishops' calendar does not answer. Only for people signed in: each new day is a request to that page.
export const GET: RequestHandler = async ({ url, locals }) => {
	if (!locals.user) error(401, 'Na toto sa treba prihlásiť.');
	const kluc = url.searchParams.get('den') ?? '', d = den(kluc);
	if (!d) error(404, 'Taký deň v kalendári nie je.');
	const sekcie = await citaniaDna(d.d);
	return json({ citania: sekcie && naVyber(kluc, sekcie) });
};

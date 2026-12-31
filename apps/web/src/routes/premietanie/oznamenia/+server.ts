import { error, json } from '@sveltejs/kit';
import { oznam, oznameniePre, verejnyKluc, vypniMobil, zapniMobil } from '#lib/server/oznamenia.ts';
import type { RequestHandler } from './$types';

// A phone that wants to know when projecting starts (lib/server/oznamenia.ts). GET: what the message it just got is
// about, and the key to ask for them with; POST: tell this phone from now on, with one message at once, so the person
// sees that they come; DELETE: no more.
const no = { 'cache-control': 'no-store' };
export const GET: RequestHandler = ({ locals }) => json({ ...oznameniePre(locals.user), kluc: locals.user ? verejnyKluc() : null }, { headers: no });

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) error(401, 'Na toto sa treba prihlásiť.');
	const { endpoint, zariadenie } = await request.json().catch(() => ({}));
	if (!zapniMobil(locals.user, endpoint, zariadenie)) error(400, 'Tento prehliadač oznámenia neposiela.');
	return json({ prisli: await oznam(locals.user.id, { title: 'Oznámenia sú zapnuté', body: 'Keď začneš premietať, príde sem správa a ťuknutím otvoríš ovládač.', url: '/premietanie' }) });
};

export const DELETE: RequestHandler = async ({ request }) => {
	vypniMobil((await request.json().catch(() => ({}))).endpoint);
	return json({});
};

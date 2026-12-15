import { fail, redirect } from '@sveltejs/kit';
import { claim, cleanCode, screensOf } from '#lib/server/premietanie.ts';
import type { Actions, PageServerLoad } from './$types';

// Premietanie: the screens someone runs, and taking over a new one by the code it shows.
// ?spevnik=<id> comes from a songbook's Premietať: the screen picked here starts with that songbook as its program.
export const load: PageServerLoad = ({ locals, url }) => {
	if (!locals.user) redirect(303, `/prihlasenie?spat=${encodeURIComponent(url.pathname + url.search)}`);
	const book = Number(url.searchParams.get('spevnik')) || null;
	return { screens: screensOf(locals.user), book, host: url.host };
};

export const actions: Actions = {
	default: async ({ request, locals, url }) => {
		if (!locals.user) return fail(401, { kod: '', name: '', error: 'Najprv sa prihlás.' });
		const form = await request.formData();
		const typed = String(form.get('kod') ?? '');
		const name = String(form.get('name') ?? '');
		const kod = cleanCode(typed);
		if (!kod) return fail(400, { kod: typed, name, error: 'Kód má šesť znakov, tak ako ho ukazuje obrazovka.' });
		const problem = claim(kod, locals.user, name);
		if (problem) return fail(404, { kod: typed, name, error: problem });
		const book = Number(url.searchParams.get('spevnik')) || null;
		redirect(303, `/premietanie/${kod}${book ? `?spevnik=${book}` : ''}`);
	}
};

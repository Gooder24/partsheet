import { redirect } from '@sveltejs/kit';
import { cleanCode, removeScreen, screenStav, songbooksToLoad } from '#lib/server/premietanie.ts';
import type { Actions, PageServerLoad } from './$types';

// The controller of one plátno. Whoever is signed in and has its code runs it.
export const load: PageServerLoad = ({ params, locals, url }) => {
	if (!locals.user) redirect(303, `/prihlasenie?spat=${encodeURIComponent(url.pathname + url.search)}`);
	const kod = cleanCode(params.kod);
	const stav = kod ? screenStav(kod) : null;
	// a code nobody took over yet is taken over on the page before this one
	if (!kod || !stav?.claimed) redirect(303, '/premietanie');
	return { kod, name: stav.name, books: songbooksToLoad(), book: Number(url.searchParams.get('spevnik')) || null, host: url.host };
};

export const actions: Actions = {
	// lets the screen go: it shows a new code and waits to be taken over again
	pustit: ({ params, locals }) => {
		if (locals.user) removeScreen(params.kod, locals.user);
		redirect(303, '/premietanie');
	}
};

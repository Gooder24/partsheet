import { redirect } from '@sveltejs/kit';
import { akordyOf, cleanCode, ownsScreen, programOf, removeScreen, screenStav, songbooksToLoad } from '#lib/server/premietanie.ts';
import type { Actions, PageServerLoad } from './$types';

// The controller of one plátno. Whoever is signed in and has its code runs it.
export const load: PageServerLoad = ({ params, locals, url, setHeaders }) => {
	if (!locals.user) redirect(303, `/prihlasenie?spat=${encodeURIComponent(url.pathname + url.search)}`);
	const kod = cleanCode(params.kod);
	const stav = kod ? screenStav(kod) : null;
	// a code nobody took over yet is taken over on the page before this one
	if (!kod || !stav?.claimed) redirect(303, '/premietanie');
	// one address for a screen, however its code was typed
	if (kod !== params.kod) redirect(307, `/premietanie/${kod}${url.search}`);
	// songs of the program can be private
	setHeaders({ 'cache-control': 'private, no-store' });
	// before the state: it can find that a song was changed and count the program up
	const program = programOf(kod);
	return { stav: screenStav(kod) ?? stav, program, akordy: akordyOf(kod), kod, name: stav.name, own: !stav.miesto && ownsScreen(kod, locals.user), books: songbooksToLoad(), book: Number(url.searchParams.get('spevnik')) || null, host: url.host };
};

export const actions: Actions = {
	// lets the screen go: it shows a new code and waits to be taken over again
	pustit: ({ params, locals }) => {
		const kod = cleanCode(params.kod);
		if (locals.user && kod) removeScreen(kod, locals.user);
		redirect(303, '/premietanie');
	}
};

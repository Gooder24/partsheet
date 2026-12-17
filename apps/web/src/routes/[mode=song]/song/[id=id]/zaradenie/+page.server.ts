import { error, redirect } from '@sveltejs/kit';
import { canEdit } from '#lib/server/auth.ts';
import { ownerOf } from '#lib/server/edit.ts';
import { cleanZaradenie, saveZaradenie, zaradeniePiesne } from '#lib/server/zaradenie.ts';
import type { Actions, PageServerLoad } from './$types';

// Where a song fits in the Mass and in worship, for the programmes the computer proposes. Whoever may change the song
// says it.
function allowed(locals: App.Locals, url: URL, id: number) {
	if (!locals.user) redirect(303, `/prihlasenie?spat=${encodeURIComponent(url.pathname)}`);
	const p = zaradeniePiesne(id, locals.user);
	if (!p) error(404, 'Takú pieseň nemáme.');
	if (!canEdit(locals.user, ownerOf(id))) error(403, 'Kam sa pieseň hodí, určuje ten, kto ju pridal, alebo správca.');
	return { p, user: locals.user };
}

export const load: PageServerLoad = ({ params, locals, url, setHeaders }) => {
	const { p } = allowed(locals, url, params.id);
	if (p.sukromna) setHeaders({ 'x-partsheet-private': '1' });
	return { piesen: p };
};

export const actions: Actions = {
	ulozit: async ({ params, locals, url, request }) => {
		const { user } = allowed(locals, url, params.id);
		saveZaradenie(user, params.id, cleanZaradenie(await request.formData()));
		redirect(303, `/${params.mode}/song/${params.id}`);
	},
	// back to what the computer says
	navrh: ({ params, locals, url }) => {
		const { user } = allowed(locals, url, params.id);
		saveZaradenie(user, params.id, null);
		redirect(303, `/${params.mode}/song/${params.id}`);
	}
};

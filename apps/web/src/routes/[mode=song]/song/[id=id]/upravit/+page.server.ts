import { error, fail, redirect } from '@sveltejs/kit';
import { canEdit } from '#lib/server/auth.ts';
import { cleanEdit, deleteSong, editChoices, ownerOf, ownSong, saveSong } from '#lib/server/edit.ts';
import { song } from '#lib/server/songs.ts';
import { ulozSPiesnou, zaradeniePiesne } from '#lib/server/zaradenie.ts';
import { sourcesOf } from '#lib/server/songSources.ts';
import { SITE } from '#lib/web.ts';
import type { Actions, PageServerLoad } from './$types';

function allowed(locals: App.Locals, url: URL, id: number) {
	if (!locals.user) redirect(303, `/prihlasenie?spat=${encodeURIComponent(url.pathname)}`);
	if (!canEdit(locals.user, ownerOf(id))) error(403, 'Túto pieseň upraví len ten, kto ju pridal, alebo správca.');
	return locals.user;
}

export const load: PageServerLoad = ({ params, locals, url, setHeaders }) => {
	const s = song(params.id, locals.user);
	if (!s) error(404, 'Takú pieseň nemáme.');
	// not kept in the phone, as the song page (service-worker/index.ts)
	if (!s.public || s.dark) setHeaders({ 'x-partsheet-private': '1' });
	allowed(locals, url, s.id);
	return {
		id: s.id, category: s.category, choices: editChoices(), sources: sourcesOf(s.id), deletable: ownSong(s.id),
		song: { title: s.title, artist: s.artist, content: s.content, visibility: !s.public ? 'private' as const : s.needsReview ? 'review' as const : 'public' as const, difficulty: s.difficulty, instruments: s.instruments,
			zaradenie: SITE.duchovne ? zaradeniePiesne(s.id, locals.user) : null, tags: s.tags.map((t) => t.name), youtube: s.youtube, nsfw: s.nsfw, capo: s.capo }
	};
};

export const actions: Actions = {
	default: async ({ params, locals, url, request }) => {
		if (!song(params.id, locals.user)) error(404, 'Takú pieseň nemáme.');
		const user = allowed(locals, url, params.id);
		const form = await request.formData();
		if (form.get('vymazat') === 'on') {
			if (!ownSong(params.id)) return fail(400, { error: 'Pieseň zo spevnik.mustangy.sk sa tu vymazať nedá.' });
			deleteSong(user, params.id);
			redirect(303, `/${params.mode}`);
		}
		const edit = cleanEdit(form);
		if (typeof edit === 'string') return fail(400, { error: edit });
		saveSong(user, edit, params.id);
		ulozSPiesnou(user, params.id, form);
		redirect(303, `/${params.mode}/song/${params.id}`);
	}
};

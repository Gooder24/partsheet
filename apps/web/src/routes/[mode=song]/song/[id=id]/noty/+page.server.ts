import { error, fail, redirect } from '@sveltejs/kit';
import { canEdit } from '#lib/server/auth.ts';
import { ownerOf } from '#lib/server/edit.ts';
import { cleanAbc, notesOf, saveNotes } from '#lib/server/songNotes.ts';
import { song } from '#lib/server/songs.ts';
import type { Actions, PageServerLoad } from './$types';

// Noty are edited by whoever may edit the song: the one who added it, or an admin
function allowed(locals: App.Locals, url: URL, id: number) {
	if (!locals.user) redirect(303, `/prihlasenie?spat=${encodeURIComponent(url.pathname + url.search)}`);
	if (!canEdit(locals.user, ownerOf(id))) error(403, 'Noty k tejto piesni upraví len ten, kto ju pridal, alebo správca.');
	return locals.user;
}

export const load: PageServerLoad = ({ params, locals, url }) => {
	const s = song(params.id);
	if (!s) error(404, 'Takú pieseň nemáme.');
	allowed(locals, url, s.id);
	return { id: s.id, title: s.title, youtube: s.youtube, notes: notesOf(s.id), fromRecording: url.searchParams.get('z') === 'nahravky' };
};

export const actions: Actions = {
	ulozit: async ({ params, locals, url, request }) => {
		if (!song(params.id)) error(404, 'Takú pieseň nemáme.');
		const user = allowed(locals, url, params.id);
		const form = await request.formData();
		const abc = cleanAbc(String(form.get('abc') ?? ''));
		if (!abc) return fail(400, { error: 'Zápis potrebuje riadok K: s tóninou a pod ním aspoň jednu notu.', abc: String(form.get('abc') ?? ''), source: String(form.get('source') ?? '') });
		const source = String(form.get('source') ?? '') === 'nahravka' ? 'Z nahrávky' : 'Zápis v ABC';
		saveNotes(params.id, abc, user.name, notesOf(params.id)?.source === 'Z nahrávky' && source !== 'Z nahrávky' ? 'Z nahrávky, opravené' : source);
		redirect(303, `/notes/song/${params.id}`);
	},
	zmazat: async ({ params, locals, url }) => {
		if (!song(params.id)) error(404, 'Takú pieseň nemáme.');
		const user = allowed(locals, url, params.id);
		saveNotes(params.id, null, user.name, '');
		redirect(303, `/notes/song/${params.id}`);
	}
};

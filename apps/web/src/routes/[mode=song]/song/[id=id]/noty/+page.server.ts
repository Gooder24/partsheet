import { error, fail, redirect } from '@sveltejs/kit';
import { canEdit } from '#lib/server/auth.ts';
import { ownerOf } from '#lib/server/edit.ts';
import { isAudioUrl } from '#lib/server/import/audio.ts';
import { cleanAbc, notesOf, saveNotes } from '#lib/server/songNotes.ts';
import { song } from '#lib/server/songs.ts';
import type { Actions, PageServerLoad } from './$types';

// Noty are edited by whoever may edit the song: the one who added it, or an admin
function allowed(locals: App.Locals, url: URL, id: number) {
	if (!locals.user) redirect(303, `/prihlasenie?spat=${encodeURIComponent(url.pathname + url.search)}`);
	if (!canEdit(locals.user, ownerOf(id))) error(403, 'Noty k tejto piesni upraví len ten, kto ju pridal, alebo správca.');
	return locals.user;
}

export const load: PageServerLoad = ({ params, locals, url, setHeaders }) => {
	const s = song(params.id, locals.user);
	if (!s) error(404, 'Takú pieseň nemáme.');
	// not kept in the phone, as the song page (service-worker/index.ts)
	if (!s.public || s.dark) setHeaders({ 'x-partsheet-private': '1' });
	allowed(locals, url, s.id);
	return { id: s.id, title: s.title, public: s.public, video: s.youtube && isAudioUrl(s.youtube) ? s.youtube : '', notes: notesOf(s.id) };
};

export const actions: Actions = {
	ulozit: async ({ params, locals, url, request }) => {
		if (!song(params.id, locals.user)) error(404, 'Takú pieseň nemáme.');
		const user = allowed(locals, url, params.id);
		const form = await request.formData();
		const abc = cleanAbc(String(form.get('abc') ?? ''));
		if (!abc) return fail(400, { error: 'Noty potrebujú aspoň jednu notu a v zápise ABC riadok K: s tóninou.', abc: String(form.get('abc') ?? '') });
		// a tune taken down from a recording says so, also after someone corrects it
		const fromRecording = form.get('zdroj') === 'nahravka' || notesOf(params.id)?.source.startsWith('Z nahrávky');
		saveNotes(params.id, abc, user.name, fromRecording ? 'Z nahrávky, opravené' : 'Napísané v editore');
		redirect(303, `/notes/song/${params.id}`);
	},
	zmazat: async ({ params, locals, url }) => {
		if (!song(params.id, locals.user)) error(404, 'Takú pieseň nemáme.');
		const user = allowed(locals, url, params.id);
		saveNotes(params.id, null, user.name, '');
		redirect(303, `/notes/song/${params.id}`);
	}
};

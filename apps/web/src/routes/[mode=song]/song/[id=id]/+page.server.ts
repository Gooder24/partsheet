import { error, fail, redirect } from '@sveltejs/kit';
import { song, libraryOrder, anyPrivate } from '#lib/server/songs.ts';
import { bookList, neighbours, type SongList } from '#lib/songList.ts';
import { songbook } from '#lib/server/manager.ts';
import { toninaZmenena } from '#lib/server/premietanie.ts';
import { saveSongbookKey } from '#lib/server/songbookKeys.ts';
import { canEdit } from '#lib/server/auth.ts';
import { ownerOf, setChecked } from '#lib/server/edit.ts';
import { waiting } from '#lib/kontrola.ts';
import { ytId } from '#lib/zoznam.ts';
import { keyOf, normalSteps } from '#lib/key.ts';
import { myInstruments, notesOf } from '#lib/server/songNotes.ts';
import { hasChords } from '#lib/server/spevnik.ts';
import { sourcesOf } from '#lib/server/songSources.ts';
import { zaradeniePiesne } from '#lib/server/zaradenie.ts';
import { kamSaHodi } from '#lib/program/typy.ts';
import { defaultPart } from '#lib/notes/parts.ts';
import { upraviSpevnik } from '#lib/server/spolocenstva.ts';
import { SITE } from '#lib/web.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params, url, locals, setHeaders }) => {
	const s = song(params.id, locals.user);
	if (!s) error(404, 'Takú pieseň nemáme.');
	const editable = canEdit(locals.user, ownerOf(s.id));
	// whoever checks a song against its recording gets the check right away; ?text shows the song's page itself
	if (editable && waiting(s) && ytId(s.youtube) && !url.searchParams.has('text')) redirect(303, `/${params.mode}/song/${s.id}/kontrola`);
	// a private song is not kept in the phone (service-worker/index.ts), so it does not outlast a sign-out there
	if (!s.public || s.dark) setHeaders({ 'x-partsheet-private': '1' });
	// ?spevnik=<id>: opened from a songbook, so it walks the songbook, even when tapped before that page had its script
	const book = Number(url.searchParams.get('spevnik')) ? songbook(Number(url.searchParams.get('spevnik')), locals.user) : null;
	const list: SongList | null = book && bookList(book, upraviSpevnik(locals.user, book.ownerId, book.id));
	// a song opened without a list (a link, the app's history) walks the whole library
	const walked = list && neighbours(list, s.id) ? list : null;
	const around = neighbours(list ?? { q: '', songs: libraryOrder(locals.user) }, s.id) ?? neighbours({ q: '', songs: libraryOrder(locals.user) }, s.id);
	// a public song that names a private one (the songbook it walks, the song before or after it) is not kept either
	if (s.public && !s.dark && anyPrivate([...(walked?.songs ?? []), around?.prev, around?.next].flatMap((x) => (x ? [x.id] : [])))) setHeaders({ 'x-partsheet-private': '1' });
	const kam = SITE.duchovne ? zaradeniePiesne(s.id, locals.user) : null;
	return { song: s, sources: hasChords(locals.user) ? sourcesOf(s.id) : [], hodiSa: kam && { na: kamSaHodi(kam), potvrdene: kam.potvrdene }, notes: notesOf(s.id), myPart: defaultPart(myInstruments(locals.user?.id)), editable, signedIn: !!locals.user, list: walked, around };
};

export const actions: Actions = {
	// who may edit the song marks it checked (or back) right on its page, without opening the editor
	kontrola: async ({ params, request, locals }) => {
		const s = song(params.id, locals.user);
		if (!s) return fail(404, { error: 'Takú pieseň nemáme.' });
		if (!locals.user || !canEdit(locals.user, ownerOf(s.id))) return fail(403, { error: 'Kontrolu zaškrtne len ten, kto pieseň pridal, alebo správca.' });
		if (!s.public) return fail(400, { error: 'Súkromná pieseň sa nekontroluje.' });
		setChecked(locals.user, s.id, (await request.formData()).get('checked') === 'on');
		return { checked: true };
	},
	// the songbook's owner (or an admin) keeps the key the song is now shown in as the key it is played in there
	tonina: async ({ params, request, locals }) => {
		const form = await request.formData();
		const s = song(params.id, locals.user);
		const book = songbook(Number(form.get('spevnik')), locals.user);
		const steps = Number(form.get('steps'));
		if (!s || !book || !book.chapters.some((c) => c.songs.some((x) => x.id === s.id))) return fail(404, { error: 'Táto pieseň v tom spevníku nie je.' });
		if (!upraviSpevnik(locals.user, book.ownerId, book.id)) return fail(403, { error: 'Tóniny ukladá ten, kto spevník spravuje.' });
		if (!Number.isInteger(steps)) return fail(400, { error: 'Neplatná tónina.' });
		const key = keyOf(s.content, normalSteps(steps));
		if (!key) return fail(400, { error: 'Pieseň nemá akordy, nie je čo uložiť.' });
		saveSongbookKey(book.id, s.id, key);
		toninaZmenena(book.id);
		return { key };
	}
};

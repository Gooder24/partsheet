import { error, json } from '@sveltejs/kit';
import { canEdit } from '#lib/server/auth.ts';
import { ownerOf } from '#lib/server/edit.ts';
import { isAudioFile, isAudioUrl } from '#lib/server/import/audio.ts';
import { MAX_RECORDING, heard, isJobId, listen } from '#lib/server/recording.ts';
import { song } from '#lib/server/songs.ts';
import { dalsiPokus } from '#lib/server/ucty.ts';
import type { RequestHandler } from './$types';

// The notes editor asks for the melody of a recording: POST a link (url) or a sound file (file), then GET ?job=<id>
// until it is done.
function check(locals: App.Locals, id: number) {
	if (!song(id, locals.user)) error(404, 'Takú pieseň nemáme.');
	if (!canEdit(locals.user, ownerOf(id))) error(403, 'Noty k tejto piesni upraví len ten, kto ju pridal, alebo správca.');
}

export const POST: RequestHandler = async ({ params, locals, request }) => {
	check(locals, params.id);
	const plno = locals.user && dalsiPokus(locals.user);
	if (plno) return json({ error: plno }, { status: 429 });
	const form = await request.formData();
	const file = form.get('file');
	if (file instanceof File && file.size) {
		if (file.size > MAX_RECORDING) return json({ error: 'Nahrávka môže mať najviac 50 MB.' }, { status: 413 });
		if (!isAudioFile(file.name)) return json({ error: 'Toto nie je zvukový súbor, ktorý viem prečítať.' }, { status: 400 });
		return json(await listen({ file }));
	}
	const url = String(form.get('url') ?? '').trim();
	if (!isAudioUrl(url)) return json({ error: 'Vlož odkaz na video z YouTube alebo vyber zvukový súbor.' }, { status: 400 });
	return json(await listen({ url }));
};

export const GET: RequestHandler = async ({ params, locals, url }) => {
	check(locals, params.id);
	const id = url.searchParams.get('job');
	if (!isJobId(id)) error(400, 'Neplatná úloha.');
	return json(await heard(id));
};

import { error, json } from '@sveltejs/kit';
import { canEdit } from '#lib/server/auth.ts';
import { isJobId, jobStatus, MAX_RECORDING, startJob } from '#lib/server/audio.ts';
import { ownerOf } from '#lib/server/edit.ts';
import { song } from '#lib/server/songs.ts';
import type { RequestHandler } from './$types';

// The notes editor asks spevnik-audio for the melody of a recording through here: POST a YouTube link (url) or a
// file (file), then GET ?job=<id> until it is done and carries the ABC.
const check = (locals: App.Locals, id: number) => {
	const s = song(id);
	if (!s) error(404, 'Takú pieseň nemáme.');
	if (!canEdit(locals.user, ownerOf(id))) error(403, 'Noty k tejto piesni upraví len ten, kto ju pridal, alebo správca.');
	return s;
};

export const POST: RequestHandler = async ({ params, locals, request }) => {
	check(locals, params.id);
	const form = await request.formData();
	const file = form.get('file');
	const url = String(form.get('url') ?? '').trim();
	if (file instanceof File && file.size) {
		if (file.size > MAX_RECORDING) return json({ error: 'Nahrávka môže mať najviac 50 MB.' }, { status: 413 });
		return json(await startJob({ file }));
	}
	if (!/^https?:\/\/\S+$/.test(url)) return json({ error: 'Vlož odkaz na YouTube alebo vyber zvukový súbor.' }, { status: 400 });
	return json(await startJob({ url }));
};

export const GET: RequestHandler = async ({ params, locals, url }) => {
	const s = check(locals, params.id);
	const id = url.searchParams.get('job');
	if (!isJobId(id)) error(400, 'Neplatná úloha.');
	return json(await jobStatus(id, s.title));
};

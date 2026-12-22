// POST the import form here; the answer is a stream of events (text/event-stream, one `data: {json}` each). The
// run goes on to the end even when the page that started it closes, so no song is left half-saved.
import { error } from '@sveltejs/kit';
import { MAX_PHOTOS } from '#lib/photo.ts';
import { runImport, type ImportEvent, type ImportInput } from '#lib/server/import/run.ts';
import { vyberZisky, zaradPiesen } from '#lib/server/zoznam.ts';
import type { RequestHandler } from './$types';

function inputOf(form: FormData): ImportInput | string {
	const mode = form.get('mode');
	if (mode === 'text') {
		const text = form.get('text');
		return typeof text === 'string' && text.trim() ? { mode, text } : 'Vlož text piesní.';
	}
	if (mode === 'file') {
		const file = form.get('file');
		return file instanceof File && file.size > 0 ? { mode, file } : 'Vyber súbor.';
	}
	if (mode === 'photo') {
		const files = form.getAll('photos').filter((f): f is File => f instanceof File && f.size > 0);
		if (!files.length) return 'Vyber aspoň jednu fotku.';
		if (files.length > MAX_PHOTOS) return `Naraz sa dá prečítať najviac ${MAX_PHOTOS} fotiek, vybraných je ${files.length}.`;
		return { mode, files, artist: String(form.get('artist') ?? '') };
	}
	if (mode === 'link') {
		const urls = String(form.get('urls') ?? '').split(/\s+/).filter(Boolean);
		return urls.length ? { mode, urls } : 'Vlož aspoň jeden odkaz.';
	}
	return 'Neznámy spôsob importu.';
}

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) error(401, 'Najprv sa prihlás.');
	const user = locals.user;
	const form = await request.formData();
	const input = inputOf(form);
	const category = String(form.get('category') ?? '').trim() || undefined;
	const source = String(form.get('source') ?? '').trim() || undefined;
	let zoznam = String(form.get('zoznam') ?? '');
	const opt = { private: form.get('private') === 'on', youtube: form.get('youtube') === 'on', category, source };

	const enc = new TextEncoder();
	let open = true;
	const stream = new ReadableStream<Uint8Array>({
		start(ctrl) {
			const send = (e: ImportEvent) => {
				if (open) ctrl.enqueue(enc.encode(`data: ${JSON.stringify(e)}\n\n`));
			};
			void (async () => {
				try {
					if (typeof input === 'string') send({ status: 'error', error: input }), send({ status: 'complete', saved: 0 });
					else for await (const e of runImport(user, input, opt)) {
						// opened from a row of /zoznam: the first song that comes out of it is that row's song
						if (zoznam && (e.status === 'saved' || e.status === 'updated' || e.status === 'duplicate' || e.status === 'source')) {
							zaradPiesen(user, zoznam, e.id, e.status === 'saved');
							zoznam = '';
						}
						if (e.status === 'complete') for (const z of vyberZisky(user.username)) send({ status: 'info', label: `+${z.body} XP · ${z.popis}` });
						send(e);
					}
				} catch (e) {
					send({ status: 'error', error: `Import spadol: ${e instanceof Error ? e.message : String(e)}` });
					send({ status: 'complete', saved: 0 });
				} finally {
					if (open) ctrl.close();
					open = false;
				}
			})();
		},
		cancel() {
			open = false;
		}
	});
	return new Response(stream, { headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no' } });
};

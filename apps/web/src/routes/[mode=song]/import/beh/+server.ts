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

// Serialize large multipart uploads across all sites in the process so two 50 MB files are never buffered in RAM at once.
const uploadQueue = globalThis as { __partsheetUploadLock?: Promise<void> };
async function acquireUploadSlot(): Promise<() => void> {
	const prev = uploadQueue.__partsheetUploadLock ?? Promise.resolve();
	let release!: () => void;
	const next = new Promise<void>((r) => (release = r));
	uploadQueue.__partsheetUploadLock = prev.then(() => next);
	await prev;
	let freed = false;
	return () => {
		if (freed) return;
		freed = true;
		release();
	};
}

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) error(401, 'Najprv sa prihlás.');
	const user = locals.user;
	const len = Number(request.headers.get('content-length') ?? 0);
	const isMultipart = (request.headers.get('content-type') ?? '').includes('multipart/form-data');
	const needSlot = len > 1_000_000 || (isMultipart && !request.headers.has('content-length'));
	const releaseSlot = needSlot ? await acquireUploadSlot() : () => {};

	let input: ImportInput | string;
	let category: string | undefined;
	let source: string | undefined;
	let zoznam: string;
	let opt: { private: boolean; youtube: boolean; category?: string; source?: string; onFileSent?: () => void };
	try {
		const form = await request.formData();
		input = inputOf(form);
		category = String(form.get('category') ?? '').trim() || undefined;
		source = String(form.get('source') ?? '').trim() || undefined;
		zoznam = String(form.get('zoznam') ?? '');
		opt = { private: form.get('private') === 'on', youtube: form.get('youtube') === 'on', category, source, onFileSent: releaseSlot };
	} catch (e) {
		releaseSlot();
		throw e;
	}
	if (typeof input === 'string' || (input.mode !== 'file' && input.mode !== 'photo')) releaseSlot();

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
					releaseSlot();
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

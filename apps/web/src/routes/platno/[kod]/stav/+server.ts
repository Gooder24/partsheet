import { error, json } from '@sveltejs/kit';
import { apply, screenStav, subscribe } from '#lib/server/premietanie.ts';
import type { Stav } from '#lib/premietanie.ts';
import type { RequestHandler } from './$types';

// What a plátno shows, live: a stream of its state (text/event-stream) for the screen's own page and for every
// controller, and POST for a move. The stream sends the whole state at once and again after every change.
export const GET: RequestHandler = ({ params, url }) => {
	const teraz = screenStav(params.kod);
	if (!teraz) error(404, 'Také plátno nie je.');
	// ?raz: the state as it is now, without a stream
	if (url.searchParams.has('raz')) return json(teraz, { headers: { 'cache-control': 'no-store' } });
	const enc = new TextEncoder();
	let off: (() => void) | null = null;
	let beat: ReturnType<typeof setInterval> | undefined;
	const stop = () => {
		off?.();
		off = null;
		clearInterval(beat);
	};
	const stream = new ReadableStream<Uint8Array>({
		start(controller) {
			const push = (chunk: string) => {
				// the page went away between two messages
				try { controller.enqueue(enc.encode(chunk)); } catch { stop(); }
			};
			off = subscribe(params.kod, /^(ovladac|hudobnik|vystup)$/.test(url.searchParams.get('ako') ?? '') ? 'ovladac' : 'platno', (s: Stav) => push(`event: stav\ndata: ${JSON.stringify(s)}\n\n`));
			if (!off) return controller.close();
			// a proxy drops a stream that says nothing; a comment line keeps it open
			beat = setInterval(() => push(': tu\n\n'), 20_000);
		},
		cancel: stop
	});
	return new Response(stream, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store, no-transform', 'x-accel-buffering': 'no' } });
};

export const POST: RequestHandler = async ({ params, request, locals }) => {
	const done = apply(params.kod, await request.json().catch(() => null), locals.user);
	if (typeof done === 'string') error(done === 'Také plátno nie je.' ? 404 : done === 'Na toto sa treba prihlásiť.' ? 401 : 400, done);
	return json(done);
};

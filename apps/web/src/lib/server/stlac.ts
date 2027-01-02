import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';

// Pages and data leave the server compressed. The proxy in front (Cloudflare) would do it too, but a third worse, and a
// phone on a weak signal waits for every kilobyte.
// not a live stream (text/event-stream: a plátno's state, the import), it never ends
const TEXT = /^(text\/(?!event-stream)|application\/(json|manifest\+json))/;
// under this a compressed answer is hardly smaller
const SMALL = 1024;
const br = promisify(brotliCompress), gz = promisify(gzip);

/** How this browser takes a compressed answer. */
export function encodingOf(request: Request): 'br' | 'gzip' | null {
	const wants = request.headers.get('accept-encoding') ?? '';
	return /\bbr\b/.test(wants) ? 'br' : /\bgzip\b/.test(wants) ? 'gzip' : null;
}

/** The answer compressed as the browser asks for it; one that is short, not a text or already compressed stays as it is. */
export async function stlac(request: Request, res: Response): Promise<Response> {
	const h = res.headers, how = encodingOf(request);
	if (!how || !res.body || request.method === 'HEAD' || h.has('content-encoding') || h.has('content-range') || !TEXT.test(h.get('content-type') ?? '')) return res;
	// the browser has this very page: SvelteKit answers 304 after this, so there is nothing to compress
	if (h.has('etag') && request.headers.get('if-none-match')?.replace(/^W\//, '') === h.get('etag')) return res;
	const body = Buffer.from(await res.arrayBuffer());
	const headers = new Headers(h);
	// an address that keeps its finished answers has been through here once already
	if (!h.get('vary')?.includes('accept-encoding')) headers.append('vary', 'accept-encoding');
	if (body.length < SMALL) return new Response(body, { status: res.status, statusText: res.statusText, headers });
	const small = how === 'br' ? await br(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 5, [constants.BROTLI_PARAM_SIZE_HINT]: body.length } }) : await gz(body);
	headers.set('content-encoding', how);
	headers.set('content-length', String(small.length));
	return new Response(small, { status: res.status, statusText: res.statusText, headers });
}

import { brotliDecompressSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { stlac } from './stlac.ts';

const asks = (encoding: string) => new Request('http://x/', { headers: { 'accept-encoding': encoding } });
const long = 'Haleluja, spievajme Pánovi. '.repeat(200);
const page = () => new Response(long, { status: 201, headers: { 'content-type': 'text/html', 'set-cookie': 'a=1' } });

it('compresses a page and keeps the rest of the answer', async () => {
	const r = await stlac(asks('gzip, br'), page());
	expect([r.status, r.headers.get('content-encoding'), r.headers.get('set-cookie'), r.headers.get('vary')]).toEqual([201, 'br', 'a=1', 'accept-encoding']);
	const body = Buffer.from(await r.arrayBuffer());
	expect(body.length).toBeLessThan(long.length / 10);
	expect(brotliDecompressSync(body).toString()).toBe(long);
});

it('lets a live stream through as it is', async () => {
	const live = new Response(new ReadableStream(), { headers: { 'content-type': 'text/event-stream; charset=utf-8' } });
	expect(await stlac(asks('br'), live)).toBe(live);
});

it('leaves pictures, short answers and browsers that did not ask alone', async () => {
	expect((await stlac(asks('br'), new Response(new Uint8Array(5000), { headers: { 'content-type': 'image/jpeg' } }))).headers.has('content-encoding')).toBe(false);
	expect(await (await stlac(asks('br'), new Response('{}', { headers: { 'content-type': 'application/json' } }))).text()).toBe('{}');
	expect((await stlac(asks('identity'), page())).headers.has('content-encoding')).toBe(false);
});

it('does not compress a page the browser already has', async () => {
	const same = new Response(long, { headers: { 'content-type': 'text/html', etag: '"abc"' } });
	expect(await stlac(new Request('http://x/', { headers: { 'accept-encoding': 'br', 'if-none-match': 'W/"abc"' } }), same)).toBe(same);
});

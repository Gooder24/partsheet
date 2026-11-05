import type { Handle } from '@sveltejs/kit/hooks';
import { isMode } from '#lib/modes.ts';

export const handle: Handle = async ({ event, resolve }) => {
	// behind a proxy (Cloudflare Tunnel, Caddy) plain http still gets through, and it would drop the Secure cookie
	if (event.url.protocol === 'https:' && event.request.headers.get('x-forwarded-proto') === 'http') {
		return new Response(null, { status: 301, headers: { location: event.url.href } });
	}
	// Texty once lived at /text; phones still have that address in the home screen app and in an old service worker
	if (event.url.pathname === '/text' || event.url.pathname.startsWith('/text/')) {
		return new Response(null, { status: 308, headers: { location: '/lyrics' + event.url.pathname.slice(5) + event.url.search } });
	}
	// the last mode you opened is where / takes you next time
	const seg = event.url.pathname.split('/')[1];
	if (isMode(seg) && event.cookies.get('mode') !== seg) {
		event.cookies.set('mode', seg, { path: '/', maxAge: 60 * 60 * 24 * 365, sameSite: 'lax', secure: event.url.protocol === 'https:' });
	}
	return resolve(event);
};

import type { Handle } from '@sveltejs/kit/hooks';
import { isMode } from '#lib/modes.ts';
import { SITE } from '#lib/web.ts';
import { parseHide } from '#lib/listParts.ts';
import { COOKIE, userOf } from '#lib/server/auth.ts';
import { closeAllWs, upgradePlatno } from '#lib/server/premietanieWs.ts';
import { seesPrivate } from '#lib/server/songs.ts';
import { stlac } from '#lib/server/stlac.ts';
import { LEN_CLENOVIA, jeNovy } from '#lib/server/ucty.ts';
import { vyberZisky } from '#lib/server/zoznam.ts';
import { ZISK_COOKIE } from '#lib/zoznam.ts';

/** Exposes this build's WebSocket upgrade handler to build/index.js (works in single- and multi-site PARTSHEET_SITES). */
export function init() {
	const g = globalThis as { __partsheetUpgrade?: typeof upgradePlatno; __partsheetWsClose?: typeof closeAllWs };
	g.__partsheetUpgrade = upgradePlatno;
	g.__partsheetWsClose = closeAllWs;
}

// the lists of songs: someone who sees a private song gets them with it
const LISTS = /^\/(chords|lyrics|notes)(\/__data\.json)?$|^\/(library|search)\.json$/;

export const handle: Handle = async ({ event, resolve }) => {
	// behind a proxy (Cloudflare Tunnel, Caddy) plain http still gets through, and it would drop the Secure cookie
	if (event.url.protocol === 'https:' && event.request.headers.get('x-forwarded-proto') === 'http') {
		return new Response(null, { status: 301, headers: { location: event.url.href } });
	}
	// Texty once lived at /text; phones still have that address in the home screen app and in an old service worker
	if (event.url.pathname === '/text' || event.url.pathname.startsWith('/text/')) {
		return new Response(null, { status: 308, headers: { location: '/lyrics' + event.url.pathname.slice(5) + event.url.search } });
	}
	event.locals.ucet = event.locals.user = userOf(event.cookies.get(COOKIE));
	// by the route, not the address: that one can be written in more ways (%6Danager)
	if (jeNovy(event.locals.user) && LEN_CLENOVIA.test(event.route.id ?? '')) event.locals.user = null;
	const [, first, ...rest] = event.url.pathname.split('/');
	if (SITE.hostTexty && !event.locals.user && (first === 'chords' || first === 'notes' || first === 'manager')) {
		const to = first === 'manager' ? '/lyrics' : `/lyrics${rest.length ? '/' + rest.join('/') : ''}${event.url.search}`;
		return new Response(null, { status: 302, headers: { location: to } });
	}
	// the last mode you opened is where / takes you next time
	if (isMode(first) && event.cookies.get('mode') !== first) {
		event.cookies.set('mode', first, { path: '/', maxAge: 60 * 60 * 24 * 365, sameSite: 'lax', secure: event.url.protocol === 'https:' });
	}
	// the parts someone hid on the song cards, on <html> before the first paint (lib/listParts.ts)
	const hide = parseHide(event.cookies.get('hide')).join(' ');
	// someone who sees a private song never gets a 304: the browser would hand the phone its stored copy from before
	// the song went private, without the x-partsheet-private below
	const sees = seesPrivate(event.locals.user);
	if (sees) event.request.headers.delete('if-none-match');
	const res = await resolve(event, { transformPageChunk: ({ html }) => html.replace('%partsheet.hide%', hide) });
	// a page with a private song, its own or named among others, says x-partsheet-private: the phone keeps no copy of it
	// (service-worker/index.ts) and the browser does not store it either, so it cannot come back as a 304 later
	if (!res.headers.has('x-partsheet-private') && LISTS.test(event.url.pathname) && sees) res.headers.set('x-partsheet-private', '1');
	if (res.headers.has('x-partsheet-private')) res.headers.set('cache-control', 'private, no-store');
	// XP this request earned: the page says so once and deletes the cookie (lib/zisk.svelte.ts)
	if (event.request.method === 'POST' && event.locals.user) {
		const zisky = vyberZisky(event.locals.user.username);
		if (zisky.length) res.headers.append('set-cookie', `${ZISK_COOKIE}=${encodeURIComponent(JSON.stringify(zisky))}; Path=/; Max-Age=60; SameSite=Lax${event.url.protocol === 'https:' ? '; Secure' : ''}`);
	}
	return stlac(event.request, res);
};

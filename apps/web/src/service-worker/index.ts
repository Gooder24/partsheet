// Makes Partsheet an app that works without a signal. The code is stored on install. The whole songbook (every song
// in Akordy and Texty, both libraries) is downloaded into the phone and kept up to date: after the first download only
// songs that changed are fetched again. Pages are served from the network first and from the kept copy when the
// network is gone or too slow (a camp, a church basement).
import { self } from '$app/service-worker';
import { immutable, assets } from '$app/manifest';
import { version } from '$app/env';

const SHELL = `shell-${version}`;
// pages hold the data format of this build, so they go with it; a new build downloads the songbook again
const PAGES = `pages-${version}`;
// a slow network waits this long before a kept copy is shown instead
const PATIENCE = 4000;
// after the network failed or ran out of patience, pages come from the phone at once for this long: the start
// from "/" waits once, not again on the library it redirects to (and again on that page's data)
const NO_SIGNAL = 30 * 1000;
let noSignalUntil = 0;
// how often an open app checks for changed songs
const RESYNC = 30 * 60 * 1000;
const MODES = ['chords', 'lyrics'];
const LIST = '/offline.json';
// every song with its lyrics, searched by the library page when the server cannot be reached (src/lib/search.ts)
const INDEX = '/search.json';

// paths come relative to the base path; requests are matched by absolute pathname
const abs = (p: string) => '/' + p.replace(/^\//, '');
// fonts come in many alphabets; only the ones a page uses are fetched, then kept
const isFont = (path: string) => /\.(woff2?|ttf)$/.test(path);
const precached = new Set([...immutable.map((f) => f.path).filter((p) => !isFont(p)), ...assets.map((f) => f.path)].map(abs));

/** Cache key of a page or its data: SvelteKit's own query parameters vary per navigation, the data does not. */
function keyOf(input: string | URL) {
	const url = new URL(input, self.location.origin);
	for (const k of [...url.searchParams.keys()]) if (k.startsWith('x-sveltekit-')) url.searchParams.delete(k);
	return url.pathname + url.search;
}

self.addEventListener('install', (event) => {
	event.waitUntil(caches.open(SHELL).then((c) => c.addAll([...precached])).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
	event.waitUntil((async () => {
		for (const key of await caches.keys()) if (key !== SHELL && key !== PAGES) await caches.delete(key);
		await self.clients.claim();
	})());
	sync();
});

async function fromShell(request: Request) {
	const cache = await caches.open(SHELL);
	const hit = await cache.match(request);
	if (hit) return hit;
	const res = await fetch(request);
	if (res.ok) cache.put(request, res.clone());
	return res;
}

// the pages the download keeps up to date for everyone (download() below)
const DOWNLOADED = /^\/(chords|lyrics)(\/song\/\d+(\/__data\.json)?)?$|^\/(library|search)\.json$/;
const songOf = (path: string) => /\/song\/(\d+)(\/|$)/.exec(path)?.[1];

/** Drops every kept page of a song: its modes, their data, its notes editor. */
async function forget(cache: Cache, id: string) {
	for (const r of await cache.keys()) if (songOf(new URL(r.url).pathname) === id) await cache.delete(r);
}

async function networkFirst(request: Request) {
	const cache = await caches.open(PAGES);
	const key = keyOf(request.url);
	const kept = await cache.match(key);
	// a 5xx (the server or its tunnel is down) counts as no signal; a page wins only once all of it has arrived,
	// a weak signal can send the headers and then stall
	let arrived = false;
	const fresh = fetch(request).then(async (res) => {
		if (res.status >= 500) throw new Error(`${res.status}`);
		// a page with a private song (it says x-partsheet-private) is not kept, and every copy of the song from when it
		// was public goes away
		const mark = res.headers.get('x-partsheet-private');
		const id = songOf(new URL(request.url).pathname);
		// a song that is private now, or gone for whoever asks (deleted, or made private elsewhere: 404): every kept page
		// of it goes, and the download brings the lists and the search that still name it up to date
		if ((mark === '1' || res.status === 404 || res.status === 410) && id) {
			await forget(cache, id);
			sync(true);
		} else if (mark) {
			// a page that names a private song among others (a list, a search, a songbook, the song next to it): its kept
			// copy goes, except the ones the download keeps for everyone, which it brings up to date now
			if (!DOWNLOADED.test(key)) await cache.delete(key);
			sync(true);
		} else if (res.ok && res.type === 'basic') await cache.put(key, res.clone());
		else if (res.status === 404 || res.status === 410) await cache.delete(key);
		arrived = true;
		noSignalUntil = 0;
		return res;
	});
	const noSignal = () => {
		if (!arrived) noSignalUntil = Date.now() + NO_SIGNAL;
	};
	fresh.catch(noSignal);
	const patience = () => new Promise<void>((resolve) => setTimeout(resolve, Date.now() < noSignalUntil ? 0 : PATIENCE));
	const fallback = async () => (await pageFallback(request)) ?? offlinePage(request);
	if (!kept) {
		// the app starts at "/", which is never kept (it only redirects), and goes on to a library: a weak signal
		// must hold neither
		const path = new URL(request.url).pathname;
		if (request.mode !== 'navigate' || (path !== '/' && !MODES.includes(path.slice(1)))) return fresh.catch(fallback);
		const slow = patience().then(() => (noSignal(), fallback()));
		return Promise.race([fresh.catch(fallback), slow]);
	}
	const slow = patience().then(() => (noSignal(), kept));
	return Promise.race([fresh.catch(() => kept), slow]);
}

// "/" only redirects to the last mode, which the browser does not keep; offline it redirects to the kept library.
// A redirect and not the library page itself: under the address "/" the page has no mode and fails with 500.
// A library not kept yet goes to the other one.
// A search or filter never opened before also gets the kept library page, whose load then searches in the phone.
async function pageFallback(request: Request) {
	if (request.mode !== 'navigate') return;
	const path = new URL(request.url).pathname;
	const cache = await caches.open(PAGES);
	const library = async () => {
		for (const m of MODES) if (await cache.match(`/${m}`)) return Response.redirect(new URL(`/${m}`, self.location.origin).href, 302);
	};
	if (path === '/') return library();
	if (MODES.includes(path.slice(1))) return (await cache.match(path)) ?? library();
}

function offlinePage(request: Request) {
	const page = request.mode === 'navigate';
	const body = page
		? '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Bez signálu</title>'
			+ '<p style="font:18px/1.5 sans-serif;padding:24px">Bez signálu. Túto stránku v telefóne nemáš, '
			+ '<a href="/">otvor knižnicu</a>.</p>'
		: 'offline';
	return new Response(body, { status: 503, headers: { 'content-type': page ? 'text/html; charset=utf-8' : 'text/plain' } });
}

self.addEventListener('fetch', (event) => {
	const { request } = event;
	const url = new URL(request.url);
	if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname === LIST) return;
	// signing in and editing (a song, its notes) need the server; a kept copy would show an old form
	if (/\/(upravit|noty|nova|prihlasenie|odhlasenie)(\/__data\.json)?$/.test(url.pathname)) return;
	// Zoznam changes under many hands: no kept copy
	if (/^\/zoznam(\/|$)/.test(url.pathname)) {
		if (request.mode === 'navigate') event.respondWith(fetch(request).catch(() => offlinePage(request)));
		return;
	}
	if (precached.has(url.pathname) || url.pathname.startsWith('/_app/immutable/')) event.respondWith(fromShell(request));
	else event.respondWith(networkFirst(request));
});

// ---- the whole songbook in the phone ----

type Status = { saved: number; total: number; running: boolean; failed: boolean };
const status: Status = { saved: 0, total: 0, running: false, failed: false };
let lastSync = 0;
let running: Promise<void> | null = null;

async function report() {
	for (const client of await self.clients.matchAll()) client.postMessage({ type: 'offline', status });
}

const songPaths = (id: number) => MODES.flatMap((m) => [`/${m}/song/${id}`, `/${m}/song/${id}/__data.json`]);

async function download() {
	const cache = await caches.open(PAGES);
	// credentials omitted: the server remembers the last opened mode in a cookie, a download must not change it
	const get = async (path: string) => {
		const res = await fetch(path, { credentials: 'omit', cache: 'no-store' });
		if (!res.ok) throw new Error(`${res.status} ${path}`);
		await cache.put(path, res);
	};

	const list: { songs: [number, string][] } = await (await fetch(LIST, { cache: 'no-store' })).json();
	const before = await cache.match(LIST);
	const known = new Map<number, string>(before ? (await before.json()).songs : []);
	const ids = new Set(list.songs.map(([id]) => id));

	// a song no longer in the list (deleted, or made private) may still be named on any kept page: a list, a search,
	// a songbook, the song next to it. Its pages and the pages opened by hand go, and every song is fetched again over
	// its kept copy, so the phone can still be used offline while that runs. Before the first download finished nobody
	// knows what left the list, so the same cleaning.
	const gone = [...known.keys()].filter((id) => !ids.has(id));
	if (gone.length || !before) for (const r of await cache.keys()) {
		const path = keyOf(r.url);
		const id = songOf(path);
		if (!DOWNLOADED.test(path) || (id && !ids.has(Number(id)))) await cache.delete(r);
	}
	const todo: number[] = [];
	for (const [id, modified] of list.songs) {
		if (gone.length || known.get(id) !== modified || !(await cache.match(`/chords/song/${id}/__data.json`))) todo.push(id);
	}

	status.total = list.songs.length;
	status.saved = status.total - todo.length;
	status.running = true;
	status.failed = false;
	await report();

	// the libraries and the search index list every song, so they are fetched whenever anything changed or they are missing
	if (todo.length || gone.length || !(await cache.match(INDEX))) {
		for (const m of MODES) await get(`/${m}`);
		await get('/library.json');
		await get(INDEX);
	}
	// four at a time: quick on a phone, light on the server
	let next = 0;
	await Promise.all(Array.from({ length: 4 }, async () => {
		while (next < todo.length) {
			const id = todo[next++];
			for (const p of songPaths(id)) await get(p);
			status.saved++;
			if (status.saved % 10 === 0) await report();
		}
	}));
	await cache.put(LIST, new Response(JSON.stringify(list), { headers: { 'content-type': 'application/json' } }));
}

let again = false;

/** force: download now, also when the last one was a moment ago; a download already running is followed by one more. */
function sync(force = false): Promise<void> {
	if (running) {
		again ||= force;
		return running;
	}
	if (!force && Date.now() - lastSync < RESYNC) return report();
	running = download()
		.then(() => { lastSync = Date.now(); })
		.catch(() => { status.failed = true; })
		.finally(async () => {
			status.running = false;
			running = null;
			await report();
			if (again) {
				again = false;
				await sync(true);
			}
		});
	return running;
}

self.addEventListener('message', (event) => {
	if (event.data?.type === 'sync') event.waitUntil(sync());
	// the page asks which build this is; a worker that does not answer is older than this question (src/lib/offline.svelte.ts)
	if (event.data?.type === 'version') event.source?.postMessage({ type: 'version', version });
});

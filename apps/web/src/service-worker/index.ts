// Makes Partsheet an app that works without a signal. The code is stored on install. The whole songbook (every song
// in Texty, Akordy and Noty, the libraries, Spevníky with every songbook and its print, Nastavenia) is downloaded into
// the phone and kept up to date: after the first download only songs that changed are fetched again. Every link the
// app shows opens the same way without a signal (only editing, signing in and Premietanie need one). Pages are served
// from the network first and from the kept copy when the network is gone or too slow (a camp, a church basement).
import { self } from '$app/service-worker';
import { immutable, assets } from '$app/manifest';
import { version } from '$app/env';

const SHELL = `shell-${version}`;
// pages hold the data format of this build, so they go with it; a new build downloads the songbook again
const PAGES = `pages-${version}`;
// what the plátno of a place projects without a signal (its songbooks, its background picture): data of no one build,
// so a new build leaves it (lib/premietanie.svelte.ts keeps it)
const PLATNA = 'platna';
// the pages of a plátno that a tablet or the box by the projector starts from; they survive a cleaning of the download
const PLATNO = /^\/platno(\/[A-Z0-9]{6}(\/hudobnik)?)?(\/__data\.json)?$/;
// a slow network waits this long before a kept copy is shown instead
const PATIENCE = 4000;
// after the network failed or ran out of patience, pages come from the phone at once for this long: the start
// from "/" waits once, not again on the library it redirects to (and again on that page's data)
const NO_SIGNAL = 30 * 1000;
let noSignalUntil = 0;
// how often an open app checks for changed songs
const RESYNC = 30 * 60 * 1000;
const MODES = ['chords', 'lyrics', 'notes'];
const LIST = '/offline.json';
// every song with its lyrics, searched by the library page when the server cannot be reached (src/lib/search.ts)
const INDEX = '/search.json';
// the mode opened last, where "/" goes: the server keeps it in a cookie (hooks.server.ts), the worker here
const LAST = '/last-mode';
let lastMode = '';
// the list a download not yet finished works from (download() below)
const PENDING = '/offline-pending';

// paths come relative to the base path; requests are matched by absolute pathname
const abs = (p: string) => '/' + p.replace(/^\//, '');
// fonts come in many alphabets; the Latin ones (Slovak, about 160 kB) are kept with the code, so a song is set in the
// same letters, as wide and wrapped the same, without a signal; the others are fetched once a page uses them, then kept
const isOtherFont = (path: string) => /\.(woff2?|ttf)$/.test(path) && !/-latin(-ext)?-\d+-normal\.[^./]+\.woff2$/.test(path);
const precached = new Set([...immutable.map((f) => f.path).filter((p) => !isOtherFont(p)), ...assets.map((f) => f.path)].map(abs));

/** Cache key of a page or its data: SvelteKit's own query parameters vary per navigation, the data does not. */
function keyOf(input: string | URL) {
	const url = new URL(input, self.location.origin);
	// and a plátno is the same page whatever it was opened with (?premietac, ?ako)
	for (const k of [...url.searchParams.keys()]) if (k.startsWith('x-sveltekit-') || PLATNO.test(url.pathname)) url.searchParams.delete(k);
	return url.pathname + url.search;
}

self.addEventListener('install', (event) => {
	event.waitUntil(caches.open(SHELL).then((c) => c.addAll([...precached])).then(movePlatna).then(() => self.skipWaiting()));
});

/** The plátno pages kept with the build before, fetched again for this one: a tablet that met a new build at home still
 *  starts in a church without a signal. One that cannot be fetched now stops the install, the old build goes on. */
async function movePlatna() {
	const now = await caches.open(PAGES);
	for (const key of await caches.keys()) {
		if (key === PAGES || !key.startsWith('pages-')) continue;
		for (const r of await (await caches.open(key)).keys()) {
			const path = new URL(r.url).pathname;
			if (!PLATNO.test(path)) continue;
			const res = await fetch(path, { cache: 'no-store' });
			if (res.ok) await now.put(path, res);
			else if (res.status >= 500) throw new Error(`${res.status} ${path}`);
		}
	}
}

self.addEventListener('activate', (event) => {
	event.waitUntil((async () => {
		for (const key of await caches.keys()) if (key !== SHELL && key !== PAGES && key !== PLATNA) await caches.delete(key);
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
const DOWNLOADED = /^\/(chords|lyrics|notes)(\/song\/\d+(\/__data\.json)?(\?spevnik=\d+)?)?$|^\/(library|search)\.json$|^\/manager(\/\d+(\/tlac)?)?(\/__data\.json)?(\?mod=\w+(&poradie=\w+)?)?$|^\/nastavenia(\/__data\.json)?\?od=\w+$|^\/(last-mode|offline-pending)$/;
const songOf = (path: string) => /\/song\/(\d+)(\/|$)/.exec(path)?.[1];
// a songbook's own pages, and its songs opened from it (?spevnik=)
const bookOf = (path: string) => /^\/manager\/(\d+)(\/|\?|$)|[?&]spevnik=(\d+)/.exec(path)?.slice(1).find(Boolean);
// a page opened with something in its address the download did not keep (a song from a songbook, ?spevnik=…)
// falls back to the same page without it; the library's data must fail instead, so its load searches in the phone
const bare = (key: string) => (/^\/(library|search)\.json/.test(key) ? key : key.replace(/\?.*$/, ''));

/** Drops every kept page of a song: its modes, their data, its notes editor. */
async function forget(cache: Cache, id: string) {
	for (const r of await cache.keys()) if (songOf(new URL(r.url).pathname) === id) await cache.delete(r);
}

/** The response as kept by the download marked so (download()). */
function marked(res: Response, mark: string | null | undefined) {
	if (!mark) return res;
	const headers = new Headers(res.headers);
	headers.set('x-download', mark);
	return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

/** A plátno's background picture: a new one has a new address, so the kept one never grows old; the one before goes. */
async function background(request: Request) {
	const cache = await caches.open(PLATNA);
	const hit = await cache.match(request);
	if (hit) return hit;
	const res = await fetch(request);
	if (res.status === 200) {
		const dir = request.url.replace(/[^/]+$/, '');
		for (const r of await cache.keys()) if (r.url.startsWith(dir)) await cache.delete(r);
		await cache.put(request, res.clone());
	}
	return res;
}

async function networkFirst(request: Request) {
	const cache = await caches.open(PAGES);
	const key = keyOf(request.url);
	const kept = (await cache.match(key)) ?? (await cache.match(bare(key)));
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
		// "/" says where to go by the last mode, so its data is never kept: offline pageFallback answers it from /last-mode
		// a page the download already kept, also while this one was on its way, keeps its mark, so a download cut short
		// does not fetch it again
		} else if (res.ok && res.type === 'basic' && new URL(request.url).pathname !== '/__data.json') await cache.put(key, marked(res.clone(), (await cache.match(key))?.headers.get('x-download')));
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

// "/" only redirects to the last mode, which the browser does not keep; offline it redirects to the kept library of
// the mode opened last, as the server would.
// A redirect and not the library page itself: under the address "/" the page has no mode and fails with 500.
// A library not kept yet goes to the other one.
// A search or filter never opened before also gets the kept library page, whose load then searches in the phone.
// A tap on "/" in the app asks for its data instead, and gets the same redirect in SvelteKit's data format, so the app
// moves on in place as with a signal.
async function pageFallback(request: Request) {
	const path = new URL(request.url).pathname;
	const cache = await caches.open(PAGES);
	const library = async () => {
		const last = await (await cache.match(LAST))?.text();
		for (const m of [...(last ? [last] : []), ...MODES]) if (await cache.match(`/${m}`)) return `/${m}`;
	};
	const redirect = (to: string | undefined) => to && Response.redirect(new URL(to, self.location.origin).href, 302);
	if (path === '/__data.json') {
		const to = await library();
		return to && new Response(JSON.stringify({ type: 'redirect', location: to }), { headers: { 'content-type': 'application/json' } });
	}
	if (request.mode !== 'navigate') return;
	if (path === '/') return redirect(await library());
	if (MODES.includes(path.slice(1))) return (await cache.match(path)) ?? redirect(await library());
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
	const seg = url.pathname.split('/')[1];
	if (seg !== lastMode && [...MODES, 'manager'].includes(seg)) {
		lastMode = seg;
		event.waitUntil(caches.open(PAGES).then((c) => c.put(LAST, new Response(seg))));
	}
	// signing in and editing (a song, its notes, a programme) need the server; a kept copy would show an old form
	if (/\/(upravit|noty|nova|novy|novy-program|program|zaradenie|slajdy|prihlasenie|odhlasenie)(\/__data\.json)?$/.test(url.pathname)) return;
	// Premietanie is live: the controller and a plátno's state and program come from the server, never from a kept
	// copy (the screen's own page is kept, so the box by the projector starts without a network too, and keeps the
	// place's songbooks itself); a background picture is kept, a video comes in ranges, which the browser keeps by itself
	if (/^\/platno\/[^/]+\/pozadie\/.*\.(jpe?g|png|webp|avif)$/.test(url.pathname)) return event.respondWith(background(request));
	if (/^\/platno\/[^/]+\/(stav|(program|zasoba|akordy)\.json|manifest\.webmanifest|pozadie\/.*)$/.test(url.pathname)) return;
	// communities and places are only for whoever is signed in now; Zoznam changes under many hands
	if (/^\/(premietanie|spolocenstva|miesta|pozvanka|zoznam)(\/|$)/.test(url.pathname)) {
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
	type List = { songs: [number, string][]; books?: [number, string, number[]][] };
	const fetched = await fetch(LIST, { cache: 'no-store' });
	const text = await fetched.text();
	const list: List = JSON.parse(text);
	// a download cut short (the app closed, the browser stopped the worker) goes on where it stopped: each page it
	// keeps is marked with this download, and a page with the mark is not fetched again while the list is the same
	const pending = await cache.match(PENDING);
	let mark = pending?.headers.get('x-download') ?? '';
	if (!pending || (await pending.text()) !== text) {
		mark = `${Date.now()}-${Math.random()}`;
		await cache.put(PENDING, new Response(text, { headers: { 'x-download': mark } }));
	}
	// credentials omitted: the server remembers the last opened mode in a cookie, a download must not change it
	const get = async (path: string) => {
		if ((await cache.match(path))?.headers.get('x-download') === mark) return;
		const res = await fetch(path, { credentials: 'omit', cache: 'no-store' });
		if (!res.ok) throw new Error(`${res.status} ${path}`);
		await cache.put(path, marked(res, mark));
	};
	const before = await cache.match(LIST);
	const old: List | null = before ? await before.json() : null;
	const known = new Map<number, string>(old?.songs ?? []);
	const ids = new Set(list.songs.map(([id]) => id));
	const books = (list.books ?? []).map(([id]) => id);
	const booksChanged = JSON.stringify(old?.books ?? null) !== JSON.stringify(list.books ?? null);
	const bookBefore = new Map((old?.books ?? []).map(([id, v, songs]) => [id, JSON.stringify([v, songs])]));

	// a song no longer in the list (deleted, or made private) may still be named on any kept page: a list, a search,
	// a songbook, the song next to it. Its pages and the pages opened by hand go, and every song is fetched again over
	// its kept copy, so the phone can still be used offline while that runs. Before the first download finished nobody
	// knows what left the list, so the same cleaning. A songbook no longer in the list goes the same way.
	const gone = [...known.keys()].filter((id) => !ids.has(id));
	if (gone.length || !before || booksChanged) for (const r of await cache.keys()) {
		const path = keyOf(r.url);
		const id = songOf(path);
		const book = bookOf(path);
		if (PLATNO.test(path)) continue;
		if (!DOWNLOADED.test(path) || (id && !ids.has(Number(id))) || (book && !books.includes(Number(book)))) await cache.delete(r);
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

	// the libraries, the search index, Spevníky (with what changed lately), the songbooks and their print and
	// Nastavenia all name songs, so they are fetched whenever anything changed or they are missing. The print and
	// Nastavenia come with each address their links make.
	const pages: string[] = [];
	if (todo.length || gone.length || booksChanged || !(await cache.match(INDEX))) {
		const prints = (b: number) => ['lyrics', 'chords'].flatMap((mod) => ['', '&poradie=strany', '&poradie=spevnik'].map((p) => `/manager/${b}/tlac?mod=${mod}${p}`));
		const withData = (p: string) => [p, p.replace(/(\?|$)/, '/__data.json$1')];
		pages.push(...MODES.map((m) => `/${m}`), '/library.json', INDEX,
			...['/manager', ...[...MODES, 'manager'].map((m) => `/nastavenia?od=${m}`), ...books.flatMap((b) => [`/manager/${b}`, ...prints(b)])].flatMap(withData));
	}
	// a song opened from a songbook walks the songbook and plays in its key (?spevnik=, song +page.server.ts): every song
	// of a songbook that changed, or that has a changed song, is fetched again that way in every mode
	const changed = new Set([...todo, ...gone]);
	for (const [b, v, songs] of list.books ?? []) {
		if (!gone.length && bookBefore.get(b) === JSON.stringify([v, songs]) && !songs.some((id) => changed.has(id))) continue;
		for (const id of songs) for (const p of songPaths(id)) pages.push(p.replace(/(\/__data\.json)?$/, `$1?spevnik=${b}`));
	}
	// four at a time: quick on a phone, light on the server
	const jobs = [...pages.map((p) => () => get(p)), ...todo.map((id) => async () => {
		for (const p of songPaths(id)) await get(p);
		status.saved++;
		if (status.saved % 10 === 0) await report();
	})];
	let next = 0;
	await Promise.all(Array.from({ length: 4 }, async () => {
		while (next < jobs.length) await jobs[next++]();
	}));
	await cache.put(LIST, new Response(text, { headers: { 'content-type': 'application/json' } }));
	await cache.delete(PENDING);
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

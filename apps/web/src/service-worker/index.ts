// Makes Partsheet an app that works without a signal and opens without waiting for one. The code is stored on install.
// The songbook (every public song once, and what Spevníky and the libraries say about them, lib/spevnik.ts) is downloaded
// into the phone and kept up to date: after the first download only songs that changed are fetched again. The worker puts
// the pages together from it: every link the app shows opens the same way without a signal (only editing, signing in and
// Premietanie need one). With a signal the libraries, songs and Spevníky also come from the phone at once; the worker asks
// the server at the same time whether anything changed and the open page then shows it. Other pages come from the network
// first and from a kept copy when the network is gone or too slow (a camp, a church basement).
import { self } from '$app/service-worker';
import { immutable, assets } from '$app/manifest';
import { version } from '$app/env';
import withoutSignal from 'virtual:bez-signalu';
import { stringify } from 'devalue';
import { FIRST } from '#lib/modes.ts';
import { SITE } from '#lib/web.ts';
import { BOOK, FORMAT, LIBRARY, libraryOf, pageOf, PRINT, searchOf, SONG, songbookOf, type Frame, type Me, type Songbook, type State, type WholeSong } from '#lib/spevnik.ts';

const SHELL = `shell-${version}`;
// pages opened by hand hold the data format of this build, so they go with it
const PAGES = `pages-${version}`;
// the songbook is data of no one build: a new build goes on with it
const SONGBOOK = `spevnik-${FORMAT}`;
// what the plátno of a place projects without a signal (its songbooks, its background picture): data of no one build,
// so a new build leaves it (lib/premietanie.svelte.ts keeps it)
const PLATNA = 'platna';
// the fonts with the letters of other languages, once a song needed them: the same files in every build, so a new one leaves them
const LETTERS = 'pisma';
// the pages of a plátno that a tablet or the box by the projector starts from; they survive a cleaning of the download
const PLATNO = /^\/platno(\/(kde|akordy|[A-Z0-9]{6}(\/hudobnik)?))?(\/__data\.json)?$/;
// a slow network waits this long before a kept copy is shown instead
const PATIENCE = 4000;
// after the network failed or ran out of patience, pages come from the phone at once for this long: the start
// from "/" waits once, not again on the library it redirects to (and again on that page's data)
const NO_SIGNAL = 30 * 1000;
let noSignalUntil = 0;
// how often an open app that nobody touches checks for changed songs, and how often one in use does
const RESYNC = 30 * 60 * 1000;
const IN_USE = 10 * 1000;
// after a form was sent (a song saved, someone signed in or out) pages come from the server again for this long
const AFTER_SAVE = 15 * 1000;
let savedUntil = 0;
const MODES = ['chords', 'lyrics', 'notes'];
const LIST = '/offline.json';
const SONGS = '/spevnik.json';
// the app with no page in it: it starts from this at any address (routes/obal)
const BLANK = '/obal';
// in SONGBOOK: the finished songbook, the songs of a download not finished yet, who is signed in, and the mode opened
// last, where "/" goes (the server keeps that one in a cookie, hooks.server.ts)
const WHOLE = '/spevnik';
const PART = '/spevnik-cast';
const ME = '/ja';
const LAST = '/last-mode';
let lastMode = '';

// paths come relative to the base path; requests are matched by absolute pathname
const abs = (p: string) => '/' + p.replace(/^\//, '');
// The code of the pages that work without a signal is kept from the start (vite.config.ts says which), and the letters of the
// songs (lib/ds/pisma), so a song is as wide and wrapped the same. The rest (the editors, the letters of other languages)
// is fetched once a page uses it, then kept.
const isLetters = (path: string) => /\/pismo-[^/]*\.woff2$/.test(path);
// the page of an error, which the app wants at every start though nothing names it
const ERROR_PAGE = immutable.map((f) => f.path).find((p) => /\/nodes\/1\.[^/]+\.js$/.test(p));
// what draws the notes is a third of all the code: it comes with the first song that has notes
const isNotes = (path: string) => /\/abcjs[^/]*\.js$/.test(path);
const precached = new Set([...withoutSignal, ...immutable.map((f) => f.path).filter(isLetters), ...assets.map((f) => f.path)].map(abs));

/** Cache key of a page or its data: SvelteKit's own query parameters vary per navigation, the data does not. */
function keyOf(input: string | URL) {
	const url = new URL(input, self.location.origin);
	// and a plátno is the same page whatever it was opened with (?premietac, ?ako)
	for (const k of [...url.searchParams.keys()]) if (k.startsWith('x-sveltekit-') || PLATNO.test(url.pathname)) url.searchParams.delete(k);
	return url.pathname + url.search;
}

self.addEventListener('install', (event) => {
	event.waitUntil((async () => {
		const shell = await caches.open(SHELL);
		// the blank page signed out: who is signed in comes with the data
		await shell.addAll([...precached, new Request(BLANK, { credentials: 'omit', cache: 'no-store' })]);
		// a phone that has notes shows them offline with this build too, from its first moment
		await addNotes((await readKept<Whole>(WHOLE))?.songs);
		await movePlatna();
		await self.skipWaiting();
	})());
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
		for (const key of await caches.keys()) if (![SHELL, PAGES, SONGBOOK, PLATNA, LETTERS].includes(key)) await caches.delete(key);
		await self.clients.claim();
		await rememberFirst();
	})());
	sync();
});

/** The very first page came before this worker, which saw no mode being opened: without one the next start from "/" would
 *  wait for the network. The window in front comes first; one that is on no mode says nothing. */
async function rememberFirst() {
	const cache = await caches.open(SONGBOOK);
	if (lastMode || (await cache.match(LAST))) return;
	const [front] = await self.clients.matchAll({ type: 'window' });
	const seg = front ? new URL(front.url).pathname.split('/')[1] : '';
	if (!lastMode && [...MODES, 'manager'].includes(seg)) await cache.put(LAST, new Response(seg));
}

async function fromShell(request: Request) {
	const cache = await caches.open(request.url.endsWith('.woff2') && !isLetters(request.url) ? LETTERS : SHELL);
	const hit = await cache.match(request);
	if (hit) return hit;
	const res = await fetch(request);
	if (res.ok) cache.put(request, res.clone());
	return res;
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

// ---- pages put together in the phone ----

type Whole = { v: string; versions: [id: number, v: string][]; songs: WholeSong[]; frame: Frame };
type Kept = { v: string; versions: Map<number, string>; book: Songbook };
let kept: Promise<Kept | null> | null = null;
let me: Promise<Me | null> | null = null;

const readKept = async <T>(key: string): Promise<T | null> => (await (await caches.open(SONGBOOK)).match(key))?.json() ?? null;
const keep = async (key: string, data: unknown) => (await caches.open(SONGBOOK)).put(key, new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json' } }));
/** The songbook in the phone, null before its first download is finished. */
const songbook = () => (kept ??= readKept<Whole>(WHOLE).then((w) => w && { v: w.v, versions: new Map(w.versions), book: songbookOf(w.songs, w.frame) }));
const signedIn = () => (me ??= readKept<Me>(ME));

const jsonOf = (body: string) => new Response(body, { headers: { 'content-type': 'application/json' } });
/** Data as SvelteKit's __data.json: the root layout's (who is signed in) and the page's; '0' in the mask is not asked for. */
function dataOf(url: URL, user: Me | null, page: { data: object | null; uses?: object }) {
	const mask = url.searchParams.get('x-sveltekit-invalidated') ?? '11';
	const node = (i: number, data: object | null, uses: object = {}) => (mask[i] === '0' ? '{"type":"skip"}' : data ? `{"type":"data","data":${stringify(data)},"uses":${JSON.stringify(uses)}}` : 'null');
	return jsonOf(`{"type":"data","nodes":[${node(0, { user: user && { name: user.name } })},${node(1, page.data, page.uses)}]}`);
}

/** The answer made from the songbook in the phone, null when this is not a page it can make. */
async function fromPhone(request: Request): Promise<Response | null> {
	const url = new URL(request.url), k = await songbook();
	if (!k) return null;
	if (url.pathname === '/library.json') return jsonOf(JSON.stringify(libraryOf(k.book, url)));
	if (url.pathname === '/search.json') return jsonOf(JSON.stringify(searchOf(k.book)));
	const data = url.pathname.endsWith('/__data.json');
	if (!data && request.mode !== 'navigate') return null;
	const page = new URL(url);
	if (data) page.pathname = url.pathname.slice(0, -'/__data.json'.length) || '/';
	const user = await signedIn(), made = pageOf(k.book, user, page);
	if (!made) return null;
	return data ? dataOf(url, user, made) : blankPage(page);
}

/** The blank page for an address, which names what the app is going to ask for, so it comes beside the code and not after it. */
async function blankPage(url: URL) {
	const kept = await (await caches.open(SHELL)).match(BLANK);
	if (!kept) return null;
	const wants = SONG.test(url.pathname) ? `${url.pathname}/__data.json${url.search ? `${url.search}&` : '?'}x-sveltekit-invalidated=11` : LIBRARY.test(url.pathname) ? `/library.json${url.search}` : '';
	const early = (ERROR_PAGE ? `<link rel="modulepreload" href="${abs(ERROR_PAGE)}">` : '') + (wants ? `<link rel="preload" as="fetch" crossorigin="anonymous" href="${wants.replaceAll('&', '&amp;').replaceAll('"', '%22')}">` : '');
	return new Response((await kept.text()).replace('</head>', () => `${early}</head>`), { headers: { 'content-type': 'text/html; charset=utf-8' } });
}

const pathOf = (url: URL) => url.pathname.replace(/\/__data\.json$/, '') || '/';
/** What the phone can make; nothing else is kept of these pages. */
const isMade = (path: string) => [LIBRARY, SONG, BOOK, PRINT].some((r) => r.test(path)) || ['/manager', '/nastavenia', '/library.json', '/search.json'].includes(path);

/** Whether this comes from the phone without asking the network first. */
async function atOnce(request: Request, url: URL) {
	const path = pathOf(url), song = SONG.exec(path);
	// Nastavenia shows what this browser hides (a cookie), the print and a songbook (its editor asks for search.json once) are
	// prepared with a signal: from the server
	if (Date.now() < savedUntil || PRINT.test(path) || path === '/nastavenia' || path === '/search.json') return false;
	// a songbook the phone does not have (a programme of a day long gone, one made just now) says the song's key and neighbours
	const book = url.searchParams.get('spevnik');
	if (book && !(await songbook())?.book.frame.books.some((b) => b.id === Number(book))) return false;
	const user = await signedIn();
	if (!user) return true;
	// the server sends whoever checks this song against its video to the check
	if (song && user.checks.includes(Number(song[2])) && !url.searchParams.has('text')) return false;
	// the phone keeps no private song, so lists that may name one come from the server; a public song tapped in a list does not
	return !user.seesPrivate || (!!song && request.mode !== 'navigate' && !url.searchParams.has('spevnik'));
}

async function madePage(request: Request) {
	const url = new URL(request.url);
	if (await atOnce(request, url)) {
		const made = await fromPhone(request);
		if (made) return made;
	}
	let arrived = false;
	const fresh = fetch(request).then(async (res) => {
		if (res.status >= 500) throw new Error(`${res.status}`);
		await res.clone().arrayBuffer(); // all of it, as in networkFirst
		// gone or private now for whoever asks: what the phone keeps is brought up to date
		if (res.status === 404 || res.status === 410) sync(true);
		arrived = true;
		noSignalUntil = 0;
		return res;
	});
	const noSignal = () => {
		if (!arrived) noSignalUntil = Date.now() + NO_SIGNAL;
	};
	fresh.catch(noSignal);
	const instead = async () => (await fromPhone(request)) ?? fallback(request);
	return Promise.race([fresh.catch(instead), patience().then(async () => {
		if (arrived) return fresh;
		noSignal();
		// a phone without the songbook has nothing better than to go on waiting
		return (await fromPhone(request)) ?? fresh.catch(instead);
	})]);
}

// ---- everything else ----

const patience = () => new Promise<void>((resolve) => setTimeout(resolve, Date.now() < noSignalUntil ? 0 : PATIENCE));
const fallback = async (request: Request) => (await pageFallback(request)) ?? offlinePage(request);

async function networkFirst(request: Request) {
	const cache = await caches.open(PAGES);
	const key = keyOf(request.url);
	const kept = (await cache.match(key)) ?? (await cache.match(key.replace(/\?.*$/, '')));
	// a 5xx (the server or its tunnel is down) counts as no signal; a page wins only once all of it has arrived,
	// a weak signal can send the headers and then stall
	let arrived = false;
	const fresh = fetch(request).then(async (res) => {
		if (res.status >= 500) throw new Error(`${res.status}`);
		// a page with a private song (it says x-partsheet-private) is not kept
		// "/" says where to go by the last mode, so its data is never kept: offline pageFallback answers it from /last-mode
		if (res.headers.has('x-partsheet-private') || res.status === 404 || res.status === 410) await cache.delete(key);
		else if (res.ok && res.type === 'basic' && new URL(request.url).pathname !== '/__data.json') await cache.put(key, res.clone());
		arrived = true;
		noSignalUntil = 0;
		return res;
	});
	const noSignal = () => {
		if (!arrived) noSignalUntil = Date.now() + NO_SIGNAL;
	};
	fresh.catch(noSignal);
	if (!kept) {
		// the app starts at "/", which is never kept (it only redirects), and goes on to a library: a weak signal must hold neither
		const path = new URL(request.url).pathname;
		if (request.mode !== 'navigate' || path !== '/') return fresh.catch(() => fallback(request));
		return Promise.race([fresh.catch(() => fallback(request)), patience().then(async () => (noSignal(), (await pageFallback(request)) ?? fresh.catch(() => offlinePage(request))))]);
	}
	return Promise.race([fresh.catch(() => kept), patience().then(() => (noSignal(), kept))]);
}

/** Where "/" goes, as the server says it by its cookie. */
async function start(request: Request) {
	const last = lastMode || (await (await caches.open(SONGBOOK)).match(LAST).then((r) => r?.text()));
	if (last && last !== 'zoznam' && Date.now() >= savedUntil && (await songbook())) return (await pageFallback(request))!;
	return networkFirst(request);
}

// "/" only redirects to the last mode, which the browser does not keep; the phone redirects to the mode opened last, as
// the server would.
// A redirect and not the library page itself: under the address "/" the page has no mode and fails with 500.
// A tap on "/" in the app asks for its data instead, and gets the same redirect in SvelteKit's data format, so the app
// moves on in place as with a signal.
async function pageFallback(request: Request) {
	const path = new URL(request.url).pathname;
	if ((path !== '/' || request.mode !== 'navigate') && path !== '/__data.json') return;
	if (!(await songbook())) return;
	const last = await (await caches.open(SONGBOOK)).match(LAST).then((r) => r?.text());
	const to = last && last !== 'zoznam' && (last === 'lyrics' || !SITE.hostTexty || (await signedIn())) ? `/${last}` : `/${FIRST}`;
	return path === '/' ? Response.redirect(new URL(to, self.location.origin).href, 302) : jsonOf(JSON.stringify({ type: 'redirect', location: to }));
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
	if (url.origin !== self.location.origin) return;
	if (request.method !== 'GET') {
		// what a screen shows changes no song: the next one is still searched for in the phone
		if (!/^\/platno\/[^/]+\/stav$/.test(url.pathname)) savedUntil = Date.now() + AFTER_SAVE;
		return;
	}
	if (url.pathname === LIST || url.pathname === SONGS || url.pathname.startsWith(BLANK)) return;
	const seg = url.pathname.split('/')[1];
	if (seg !== lastMode && [...MODES, 'manager', 'zoznam'].includes(seg)) {
		lastMode = seg;
		event.waitUntil(caches.open(SONGBOOK).then((c) => c.put(LAST, new Response(seg))));
	}
	// Premietanie is live: the controller and a plátno's state and program come from the server, never from a kept
	// copy (the screen's own page is kept, so the box by the projector starts without a network too, and keeps the
	// place's songbooks itself); a background picture is kept, a video comes in ranges, which the browser keeps by itself
	if (/^\/platno\/[^/]+\/pozadie\/.*\.(jpe?g|png|webp|avif)$/.test(url.pathname)) return event.respondWith(background(request));
	if (/^\/platno\/[^/]+\/(stav|(program|zasoba|akordy)\.json|manifest\.webmanifest|pozadie\/.*)$/.test(url.pathname)) return;
	// signing in and editing (a song, its import, its notes, its check with the video, a programme) need the server; a kept copy would
	// show an old form. Communities and places are only for whoever is signed in now; Zoznam changes under many hands
	if (/\/(upravit|noty|kontrola|nova|novy|novy-program|program|zaradenie|import|slajdy|prihlasenie|odhlasenie)(\/__data\.json)?$/.test(url.pathname)
		|| /^\/(premietanie|spolocenstva|miesta|pozvanka|zoznam)(\/|$)/.test(url.pathname)) {
		if (request.mode === 'navigate') event.respondWith(fetch(request).catch(() => offlinePage(request)));
		return;
	}
	if (precached.has(url.pathname) || url.pathname.startsWith('/_app/immutable/')) return event.respondWith(fromShell(request));
	if (isMade(pathOf(url))) {
		event.respondWith(madePage(request));
		// did anything change since? asked beside the answer, never before it
		event.waitUntil(sync(Date.now() < savedUntil, IN_USE));
	} else event.respondWith(url.pathname === '/' || url.pathname === '/__data.json' ? start(request) : networkFirst(request));
});

// ---- projecting has started (lib/server/oznamenia.ts) ----

// The message itself is empty, what it is about says the server. It is always shown, also when that cannot be asked:
// an iPhone takes the permission away from a page that gets a message and shows nothing.
self.addEventListener('push', (event) => {
	event.waitUntil((async () => {
		const o = await fetch('/premietanie/oznamenia', { cache: 'no-store', signal: AbortSignal.timeout(8000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
		await self.registration.showNotification(o?.title ?? 'Premietanie', { body: o?.body ?? 'Ťukni a ovládaj plátno z tohto mobilu.', icon: '/icon-192.png', tag: 'premietanie', data: o?.url ?? '/premietanie' });
	})());
});
self.addEventListener('notificationclick', (event) => {
	event.notification.close();
	const url = new URL(String(event.notification.data ?? '/premietanie'), self.location.origin).href;
	event.waitUntil((async () => {
		// the controller that is open already comes forward, a song somebody plays from is left alone
		const open = (await self.clients.matchAll({ type: 'window' })).find((c) => c.url.split('?')[0] === url);
		await (open ? open.focus() : self.clients.openWindow(url));
	})());
});

// ---- the whole songbook in the phone ----

type Status = { saved: number; total: number; running: boolean; failed: boolean };
const status: Status = { saved: 0, total: 0, running: false, failed: false };
let lastSync = 0;
let running: Promise<void> | null = null;

async function tell(message: object) {
	for (const client of await self.clients.matchAll()) client.postMessage(message);
}
const report = () => tell({ type: 'offline', status });

// a weak signal brings a hundred songs (about 40 kB) before it goes; a download cut short keeps the ones it has
const BATCH = 100;
// A connection that died without a word never answers, and every later try would only wait with this one. After this long
// with nothing coming the try ends and the next one goes on from what is here already; a slow one that still brings something goes on.
const SILENCE = 60 * 1000;

/** The whole answer, or an error once the connection has been silent for too long. An answer that refuses, or has songs of
 *  another songbook than `v`, is an error as soon as it begins: nobody waits for the rest of it. */
async function whole(path: string, init?: RequestInit, v?: string) {
	const stop = new AbortController();
	let t: ReturnType<typeof setTimeout> | undefined;
	const alive = () => { clearTimeout(t); t = setTimeout(() => stop.abort(), SILENCE); };
	try {
		alive();
		const res = await fetch(path, { cache: 'no-store', ...init, signal: stop.signal });
		if (!res.ok) throw new Error(`${res.status} ${path}`);
		if (v && res.headers.get('x-spevnik') !== v) throw new Error('the songbook changed meanwhile');
		const r = res.clone().body?.getReader();
		do alive(); while (r && !(await r.read()).done);
		return res;
	} finally {
		clearTimeout(t);
	}
}

async function download() {
	const before = await songbook(), was = JSON.stringify(await signedIn());
	const res = await whole(`${LIST}?v=${before?.v ?? ''}`);
	const state: State = await res.json();
	const other = JSON.stringify(state.me) !== was;
	if (other) {
		await keep(ME, state.me);
		me = Promise.resolve(state.me);
	}
	if (state.songs && state.frame) await take(state.v, state.songs, state.frame, before);
	else status.saved = status.total = before?.versions.size ?? 0;
	// a page made from what the phone had before shows the new state
	if (before && (other || state.songs)) await tell({ type: 'changed' });
	await addNotes((await songbook())?.book.songs);
}

/** What draws the notes, once the phone has a song with them. */
async function addNotes(songs?: WholeSong[]) {
	if (!songs?.some((s) => s.notes)) return;
	const shell = await caches.open(SHELL);
	// the browser can have it from a page with notes
	for (const f of immutable) if (isNotes(f.path) && !(await shell.match(abs(f.path)))) await shell.put(abs(f.path), await whole(abs(f.path), { cache: 'default' }));
}

async function take(v: string, versions: [number, string][], frame: Frame, before: Kept | null) {
	const cache = await caches.open(SONGBOOK);
	const have = new Map<number, [string, WholeSong]>(before?.book.songs.map((s) => [s.id, [before.versions.get(s.id) ?? '', s]]));
	const part = (await readKept<[string, WholeSong][]>(PART)) ?? [];
	for (const [v, s] of part) have.set(s.id, [v, s]);
	const todo = versions.filter(([id, v]) => have.get(id)?.[0] !== v);
	// never all of them before the whole songbook is written, also when nothing is left to fetch
	Object.assign(status, { total: versions.length, saved: versions.length - (todo.length || 1), running: true });
	await report();
	for (let i = 0; i < todo.length; i += BATCH) {
		const now = new Map(todo.slice(i, i + BATCH));
		// the songs are of the versions asked for only while nobody saved anything; the next try starts from a new list
		const res = await whole(`${SONGS}?slova=0&id=${[...now.keys()].join(',')}`, { credentials: SITE.hostTexty ? 'same-origin' : 'omit' }, v);
		for (const s of (await res.json()) as WholeSong[]) {
			have.set(s.id, [now.get(s.id) ?? '', s]);
			part.push([now.get(s.id) ?? '', s]);
		}
		if (i + BATCH >= todo.length) break; // the last ones count once the whole songbook is written
		await keep(PART, part);
		status.saved += now.size;
		await report();
	}
	// in the server's order, the most opened first
	const songs = versions.flatMap(([id]) => have.get(id)?.[1] ?? []);
	// a song kept by an older build has its words twice
	for (const s of songs) delete (s as { lyrics?: string }).lyrics;
	await keep(WHOLE, { v, versions, songs, frame } satisfies Whole);
	status.saved = versions.length;
	await cache.delete(PART);
	kept = Promise.resolve({ v, versions: new Map(versions), book: songbookOf(songs, frame) });
}

let again = false;

/** Asks the server what changed unless it did less than `every` ago and got it all; force: now, and when a check is running, once more after it. */
function sync(force = false, every = RESYNC): Promise<void> {
	if (running) {
		again ||= force;
		return running;
	}
	if (!force && !status.failed && Date.now() - lastSync < every) return Promise.resolve();
	running = download()
		.then(() => { lastSync = Date.now(); status.failed = false; })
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
	if (event.data?.type === 'sync') event.waitUntil(sync().then(report));
	// the page asks which build this is; a worker that does not answer is older than this question (src/lib/offline.svelte.ts)
	if (event.data?.type === 'version') event.source?.postMessage({ type: 'version', version });
});

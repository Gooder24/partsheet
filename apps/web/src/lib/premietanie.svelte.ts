// One live connection to a plátno, for the screen's page and for the controller. Moves are made here first and
// sent after: a press of Ďalej shows at once, and a screen without a network keeps going through the program it
// holds (the clicker by the projector). What was pressed meanwhile is sent when the server answers again.
import { decodeByte, encodeMove, kde, kopia, nextPos, prevPos, type Kopia, type Pos, type ProgSong, type Stav, type Zariadenie, type Zasoba } from './premietanie.ts';

// `co` is the song of `pos`, which finds it again when the order changed meanwhile; `kniha` is a songbook picked on
// the screen itself; `kedy` says since when the move waits; `prog` is the program version `pos` belongs to
type Move = { pos?: Pos; co?: Kopia; blank?: boolean; kniha?: number; kedy?: number; prog?: number };
type Kept = { stav: Stav; program: ProgSong[]; prog: number; unsent?: Move | null };
// a move kept over a reload is sent only while the same Mass can still be on, not at the next one
const STILL_ON = 3 * 60 * 60 * 1000;
// Nothing heard this long after a press or a question means the link died silently. A weak signal answers late, and a
// new connection costs it far more than waiting, so each miss in a row doubles the wait, up to the last value.
const ACK_TIMEOUT = 8000, ACK_MAX = 30_000;
// a link that said nothing this long is asked whether it still lives; the screen would otherwise wait on a dead one
const TICHO = 25_000;
// a screen is asked sooner: it sends nothing by itself, so a press made elsewhere would not show on it for half a minute
const TICHO_PLATNA = 5000;
// a WebSocket upgrade that hangs this long (a firewall dropping it) gives way to EventSource + POST; moves go by POST sooner
const CONNECT_TIMEOUT = 10_000, CONNECT_POST = 4000;
const POST_TIMEOUT = 20_000;
// a network that has carried a WebSocket here is only weak when one fails: the bigger transport comes after this many
const WS_POKUSY = 3;
// everything the place's plátno can show, in a cache the worker's updates leave alone (service-worker/index.ts)
const PLATNA = 'platna';

/** Gives `set` the width of a text in the plátno's font, in ems, once that font is loaded. */
export function sirkaTextu(set: (width: (text: string) => number) => void) {
	document.fonts.load('700 100px "Atkinson Hyperlegible Next"').finally(() => {
		const ctx = document.createElement('canvas').getContext('2d');
		if (!ctx) return;
		ctx.font = '700 100px "Atkinson Hyperlegible Next", sans-serif';
		set((text) => ctx.measureText(text).width / 100);
	});
}

// ---- which device this is ----

const ZARIADENIE = 'partsheet.zariadenie', PREMIETAC = 'partsheet.premietac', PREVZIAT = 'partsheet.prevziat';
const citaj = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const pis = (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* no storage: this once */ } };
/** This browser, the same one every time it opens the page. */
export function toto(): Zariadenie {
	let id = citaj(ZARIADENIE);
	if (!id) pis(ZARIADENIE, (id = Array.from(crypto.getRandomValues(new Uint8Array(9)), (b) => b.toString(16).padStart(2, '0')).join('')));
	const ua = navigator.userAgent;
	// an iPad says it is a Mac, only its screen can be touched
	const meno = /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? 'iPad' : /iPhone/.test(ua) ? 'iPhone' : /Android/.test(ua) ? (/Mobile/.test(ua) ? 'mobil s Androidom' : 'tablet s Androidom')
		: /CrOS/.test(ua) ? 'Chromebook' : /Windows/.test(ua) ? 'počítač s Windowsom' : /Macintosh/.test(ua) ? 'Mac' : 'počítač s Linuxom';
	return { id, meno };
}
/** Whether this device projects at the plátno; remembered until another place's plátno takes it. */
export const premietam = (kod: string) => citaj(PREMIETAC) === kod;
export const budemPremietat = (kod: string | null) => pis(PREMIETAC, kod);
/** The plátno this browser is, or was last. */
export const naposledy = () => citaj('partsheet.platno');
export const pamatajPlatno = (kod: string) => pis('partsheet.platno', kod);
export const zabudniPlatno = () => pis('partsheet.platno', null);
/** Since when this device wants the plátno and has not told the server yet (no signal); null when it has nothing to say. */
export const chcemOd = (kod: string) => { const [k, t] = (citaj(PREVZIAT) ?? '').split(' '); return k === kod ? Number(t) || null : null; };
export const chcem = (kod: string, od: number | null) => pis(PREVZIAT, od === null ? null : `${kod} ${od}`);

/** `od`: this device when it projects at the place, so that its moves end when another one took the place over; null
 *  while it is still to become the projector, the moves wait for that. `zaciatok`: what came with the page, to look at
 *  before the connection. It can be old (a page loaded ahead of the tap), so nothing moves the plátno by it. */
export function connect(kod: string, role: 'platno' | 'ovladac' | 'hudobnik' | 'vystup', od: () => string | null | undefined = () => undefined, zaciatok?: { stav: Stav; program: { prog: number; songs: ProgSong[] } | null }) {
	const KEY = `partsheet.platno.${kod}`;
	let stav = $state<Stav | null>(zaciatok?.stav ?? null);
	let program = $state<ProgSong[]>(zaciatok?.program?.songs ?? []);
	let online = $state(false);
	// the state and the program held here came from the server now, not with the page
	let zive = $state(!zaciatok);
	// the server says there is no such screen (it was let go, or its code ran out before anyone took it)
	let gone = $state(false);
	let error = $state('');
	// the prog the program held here belongs to
	let prog = zaciatok?.program?.prog ?? -1;
	// a move made here the server has not taken yet
	let unsent: Move | null = null;
	let sending = false;
	let source: EventSource | null = null;
	let ws: WebSocket | null = null;
	let wsReady = false;
	let useSse = false;
	// a WebSocket worked on this page; how many failed in a row since
	let wsIsiel = false, wsZle = 0;
	// when the server was last heard over the WebSocket, and how long it gets to answer
	let pocutyO = 0, cakanie = ACK_TIMEOUT;
	const ticho = role === 'platno' || role === 'vystup' ? TICHO_PLATNA : TICHO;
	let wsProg = -1;
	let wsOd: string | undefined = undefined;
	let wsRev = -1;
	let serverPos: Pos | null = null;
	let wsSent: Move | null = null;
	// the bytes on their way, in order: the server answers each with the same byte
	let naCeste: number[] = [];
	// a press went unanswered: it goes by POST, which names the song too, before bytes are trusted again
	let postom = false;
	let ackTimer: ReturnType<typeof setTimeout> | undefined;
	let connectTimer: ReturnType<typeof setTimeout> | undefined;
	let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
	let closed = false;
	let retry: ReturnType<typeof setInterval> | undefined;
	let zasoba = $state.raw<Zasoba | null>(null);
	let stiahnute = $state<string | null>(null);
	let sklad: ReturnType<typeof setInterval> | undefined;
	// the songbooks of the place were stored since the server last answered again
	let cerstva = false;
	let pocuvaOd = 0;
	// songs of the program that have not come yet
	let cakaju = new Set<number>();

	// the screen remembers its program and its place across a reload without a network; a controller needs the server anyway
	const keep = () => {
		if (role !== 'platno' || !stav) return;
		try { localStorage.setItem(KEY, JSON.stringify({ stav, program, prog, unsent } satisfies Kept)); } catch { /* no storage: nothing kept */ }
	};

	async function loadProgram() {
		try {
			const res = await fetch(`/platno/${kod}/program.json`, { cache: 'no-store' });
			if (res.status === 404) { gone = true; close(); return; }
			if (!res.ok) return;
			const body: { prog: number; songs: ProgSong[] } = await res.json();
			// a songbook was picked here meanwhile: this is the one before it
			if (unsent?.kniha) return;
			// the program changed again before this one came: the timer asks for the new one
			if (stav && body.prog < stav.prog) return;
			program = body.songs;
			prog = body.prog;
			cakaju = new Set();
			zive = true;
			keep();
			confirmProg();
			if (unsent) void flush();
		} catch { /* no network: the program held here goes on */ }
	}

	// everything the place has, so the next Mass can be picked and projected in a church without a signal
	async function loadZasoba() {
		const path = `/platno/${kod}/zasoba.json`;
		const cache = await globalThis.caches?.open(PLATNA).catch(() => null);
		if (!zasoba) {
			const kept = await cache?.match(path);
			if (kept) [zasoba, stiahnute] = [await kept.json(), kept.headers.get('date')];
		}
		try {
			// asked for at each opening and each new connection: the server sends it again only when it changed. Without the
			// sign-in, which this address does not need: whoever sees private songs always gets everything whole (hooks.server.ts)
			const res = await fetch(path, { cache: 'no-cache', credentials: 'omit' });
			if (!res.ok) return;
			const copy = new Response(await res.clone().text(), { headers: { 'content-type': 'application/json', date: new Date().toUTCString() } });
			zasoba = await res.json();
			cerstva = true;
			await cache?.put(path, copy);
			if (cache) stiahnute = new Date().toUTCString();
		} catch { /* no network: the copy stays */ }
	}

	// a move that waited this long belongs to a Mass that is over
	const zahodStare = () => { if (unsent && Date.now() - (unsent.kedy ?? 0) > STILL_ON) unsent = null; };

	function take(s: Stav) {
		if (stav && s.rev < stav.rev) return;
		// the slides of another program are not pressed: loadProgram brings the ones of this one
		if (s.prog === prog) zive = true;
		zahodStare();
		// a songbook picked here waits to be sent: until then the screen goes by it, not by what the server has
		if (unsent?.kniha && stav) {
			stav = { ...s, kniha: stav.kniha, from: stav.from, queue: stav.queue, pos: stav.pos, blank: stav.blank };
			return keep();
		}
		// someone let the screen go while this page was open on it: its code is no more
		if (stav?.claimed && !s.claimed) { gone = true; close(); return; }
		serverPos = s.pos;
		// what was pressed here and not sent yet stays on top of what the server remembers
		let pos = s.pos;
		if (unsent?.pos) {
			const song = unsent.co ? kde(s.queue, unsent.co, unsent.pos.song) : unsent.pos.song;
			if (song >= 0) pos = { song, step: unsent.pos.step };
		}
		stav = unsent ? { ...s, pos, blank: unsent.blank ?? s.blank } : s;
		if (s.prog !== prog) {
			// the songs held here go into the new order at once: a place in it must not show another song until they come
			const mam = new Map([...Object.values(zasoba?.piesne ?? {}), ...program.filter((p) => !cakaju.has(p.id))].map((p) => [p.id, p]));
			const teraz = s.queue[pos.song];
			if (teraz === undefined || mam.has(teraz)) {
				program = s.queue.map((id) => mam.get(id) ?? { id, title: '', artist: null, steps: [], drafted: false, problems: [] });
				cakaju = new Set(s.queue.filter((id) => !mam.has(id)));
			// the song that is on is not here yet: nothing rather than the slides of the program before it
			} else program = [];
			void loadProgram();
			if (role === 'platno' && s.miesto) void loadZasoba();
		}
		keep();
	}

	/** Tells the server on WS which program version (and projector device id) this page holds, once per change. */
	function confirmProg() {
		if (!ws || ws.readyState !== WebSocket.OPEN || !wsReady || !stav) return;
		if (prog < 0 || prog !== stav.prog || cakaju.size > 0) return;
		const kto = od();
		if (kto === null) return;
		if (wsProg === prog && wsOd === kto) return;
		wsProg = prog;
		wsOd = kto;
		try {
			ws.send(kto ? `${prog}:${kto}` : String(prog));
		} catch {
			// socket broke mid-send; onclose handles reconnect
		}
	}

	/** Waits for the server to say anything; silence means a dead link, which is opened again. */
	function cakajOdpoved() {
		clearTimeout(ackTimer);
		ackTimer = setTimeout(() => {
			cakanie = Math.min(cakanie * 2, ACK_MAX);
			postom = !!wsSent;
			online = false;
			listen();
		}, cakanie);
	}
	function dorucene() {
		clearTimeout(ackTimer);
		ackTimer = undefined;
		wsSent = null;
		naCeste = [];
	}

	async function flush() {
		zahodStare();
		const kto = od();
		if (sending || !unsent || kto === null || wsSent === unsent) return;
		const sent = unsent;

		// While a WebSocket connection is opening or waiting for its initial state, wait briefly instead of firing an HTTP POST.
		if (!useSse && ws && Date.now() - pocuvaOd < CONNECT_POST && (ws.readyState === WebSocket.CONNECTING || (ws.readyState === WebSocket.OPEN && !wsReady))) return;

		// Fast path: 1-byte absolute place or blank toggle over WebSocket when synced to the server's current program.
		if (ws && ws.readyState === WebSocket.OPEN && wsReady && !postom && !sent.kniha && stav && prog >= 0 && stav.prog === prog && !cakaju.size
			&& (!sent.pos || sent.prog === prog)) {
			const byte = encodeMove(program, sent);
			if (byte !== null) {
				confirmProg();
				if (wsProg === prog && wsOd === kto) {
					// not held back by one still on its way: on a slow link the last press would wait a whole round trip
					wsSent = sent;
					naCeste.push(byte);
					if (ackTimer === undefined) cakajOdpoved();
					try {
						ws.send(new Uint8Array([byte]));
					} catch {
						online = false;
						listen();
					}
					return;
				}
			}
		}
		// a byte is still on its way: this waits, or the two could arrive the other way round
		if (wsSent) return;

		sending = true;
		// a request on a dead connection would hang for minutes and hold every later press
		const vzdaj = new AbortController(), dost = setTimeout(() => vzdaj.abort(), POST_TIMEOUT);
		const post = (op: object) => fetch(`/platno/${kod}/stav`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(op), signal: vzdaj.signal });
		try {
			if (sent.kniha) {
				const res = await post({ op: 'book', id: sent.kniha, od: kto });
				if (res.status === 404) { gone = true; close(); return; }
				if (res.status >= 500) throw new Error(String(res.status));
				// loaded, or no longer to be had: either way only the place in it is left to send
				if (unsent?.kniha === sent.kniha) unsent = res.ok ? { ...unsent, kniha: undefined } : null;
				const now = res.ok ? res : await fetch(`/platno/${kod}/stav?raz`, { cache: 'no-store' });
				if (now.ok) take(await now.json());
				return;
			}
			const res = await post({ op: 'set', pos: sent.pos, co: sent.co, blank: sent.blank, od: kto });
			if (res.status === 404) { gone = true; close(); return; }
			if (!res.ok) throw new Error(String(res.status));
			if (unsent === sent) unsent = null;
			postom = false;
			take(await res.json());
		} catch (e) {
			// sent again when the stream opens or the timer fires; a stream that only looks open is found out here
			// (fetch throws a TypeError when the server was not reached at all)
			if (online && e instanceof TypeError && Date.now() - pocuvaOd > 3000) listen();
		} finally {
			clearTimeout(dost);
			sending = false;
			if (unsent && unsent !== sent) void flush();
		}
	}

	function move(m: Move) {
		if (!stav || !zive) return;
		stav = { ...stav, ...m };
		const syncedProg = stav.prog === prog && !cakaju.size ? prog : -1;
		const moveProg = m.pos ? syncedProg : (unsent?.prog ?? syncedProg);
		unsent = { ...unsent, ...m, ...(m.pos && { co: kopia(stav.queue, m.pos.song) }), prog: moveProg, kedy: Date.now() };
		keep();
		void flush();
	}

	// without its slides a song would be left by one press; they are on the way while the server answers
	const mamSlajdy = (s: Stav) => !online || !s.queue.length || (program[s.pos.song]?.id === s.queue[s.pos.song] && !cakaju.has(s.queue[s.pos.song]));

	/** Loads a songbook of the place on the screen itself, also without a network. */
	function pick(id: number) {
		const k = zasoba?.knihy.find((x) => x.id === id);
		if (!k || !stav) return;
		program = k.ids.flatMap((x) => zasoba!.piesne[x] ?? []);
		prog = -1;
		cakaju = new Set();
		const pos = { song: program.length ? 0 : -1, step: -1 };
		stav = { ...stav, kniha: id, from: k.name, queue: program.map((p) => p.id), pos, blank: false };
		unsent = { kniha: id, pos, co: kopia(stav.queue, 0), blank: false, kedy: Date.now() };
		keep();
		void flush();
	}

	/** Anything but a move (the program, the look, the name): needs the server and someone signed in. */
	async function ask(op: Record<string, unknown>): Promise<boolean> {
		error = '';
		try {
			const res = await fetch(`/platno/${kod}/stav`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(op) });
			if (!res.ok) {
				error = (await res.json().catch(() => null))?.message ?? 'Nepodarilo sa, skús to znova.';
				return false;
			}
			take(await res.json());
			return true;
		} catch {
			error = 'Server neodpovedá. Skús to znova, keď bude spojenie.';
			return false;
		}
	}

	function open() {
		closed = false;
		if (role === 'platno') {
			try {
				const kept: Kept | null = JSON.parse(localStorage.getItem(KEY) ?? 'null');
				if (kept?.stav) {
					stav = kept.stav;
					serverPos = kept.stav.pos;
					program = kept.program;
					prog = kept.prog;
					unsent = kept.unsent ?? null;
					zahodStare();
				}
			} catch { /* a broken copy: wait for the server */ }
			void loadZasoba();
			sklad = setInterval(() => void loadZasoba(), 10 * 60 * 1000);
		}
		listen();
		retry = setInterval(() => {
			if (navigator.onLine === false) return;
			// after an error page (the server restarts, the tunnel is down) the browser gives up for good
			if (useSse) {
				if (!source || source.readyState === EventSource.CLOSED) listenSse();
			} else if (!ws || ws.readyState === WebSocket.CLOSED) {
				if (!source || source.readyState === EventSource.CLOSED) listen();
			}
			void flush();
			if (ws && wsReady && ackTimer === undefined && Date.now() - pocutyO > ticho) {
				cakajOdpoved();
				try { ws.send('?'); } catch { /* onclose follows */ }
			}
			// the songs of this program did not come the first time
			if (online && stav && stav.prog !== prog) void loadProgram();
		}, 3000);
		addEventListener('online', odznova);
		addEventListener('offline', onOffline);
		document.addEventListener('visibilitychange', woke);
	}
	function dropTransport() {
		dorucene();
		clearTimeout(connectTimer);
		clearTimeout(reconnectTimer);
		const oldWs = ws;
		ws = null;
		wsReady = false;
		wsProg = -1;
		wsOd = undefined;
		wsRev = -1;
		oldWs?.close();
		source?.close();
		source = null;
	}
	function onOffline() {
		dropTransport();
		online = cerstva = false;
	}
	function listenSse() {
		if (closed || gone) return;
		dropTransport();
		cerstva = false;
		pocuvaOd = Date.now();
		let sseOpened = false;
		const es = new EventSource(`/platno/${kod}/stav?ako=${role}`);
		source = es;
		es.addEventListener('stav', (e) => {
			if (source !== es) return;
			online = true;
			take(JSON.parse((e as MessageEvent<string>).data));
		});
		es.onopen = () => {
			if (source !== es) return;
			sseOpened = true;
			useSse = true;
			online = true;
			void flush();
			// the signal is back: the place can have other songbooks by now
			if (role === 'platno' && !cerstva) void loadZasoba();
		};
		// the browser connects again by itself; a screen that is gone answers 404 for good, which only a request shows
		es.onerror = () => {
			if (source !== es) return;
			online = cerstva = false;
			// it only stood in for a WebSocket that works here when the signal is good
			if (wsIsiel) useSse = false;
			if (!sseOpened || wsIsiel) {
				// SSE failed too (offline or server down): close it so retry/online tries WebSocket again
				es.close();
				source = null;
				wsZle = 0;
			}
			void loadProgram();
		};
	}
	/** Another network, or the page is seen again: what did not work before can work now. */
	function odznova() {
		useSse = false;
		wsZle = 0;
		listen();
	}
	/** Whether the server still knows the screen; asked for by its short state, not by the whole program. */
	async function jeEste() {
		try {
			if ((await fetch(`/platno/${kod}/stav?raz`, { cache: 'no-store' })).status === 404) { gone = true; close(); }
		} catch { /* no network: nobody knows */ }
	}
	function listen() {
		if (closed || gone) return;
		if (useSse || typeof WebSocket === 'undefined') return listenSse();
		dropTransport();
		cerstva = false;
		pocuvaOd = Date.now();
		const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
		const q = new URLSearchParams({ ako: role });
		const initProg = prog >= 0 && !cakaju.size && !unsent?.kniha ? prog : -1;
		if (initProg >= 0) q.set('prog', String(initProg));
		const kto = od();
		const initOd = typeof kto === 'string' ? kto : undefined;
		if (initOd) q.set('od', initOd);
		let sock: WebSocket;
		try {
			sock = new WebSocket(`${proto}//${location.host}/platno/${kod}/ws?${q}`);
		} catch {
			return listenSse();
		}
		sock.binaryType = 'arraybuffer';
		ws = sock;
		connectTimer = setTimeout(() => {
			if (ws === sock && !wsReady) sock.close();
		}, CONNECT_TIMEOUT);
		sock.onopen = () => {
			if (ws !== sock) return;
			wsProg = initProg;
			wsOd = initOd;
			online = true;
			// the signal is back: the place can have other songbooks by now
			if (role === 'platno' && !cerstva) void loadZasoba();
		};
		sock.onmessage = (e) => {
			if (ws !== sock) return;
			clearTimeout(connectTimer);
			online = wsIsiel = true;
			wsZle = 0;
			pocutyO = Date.now();
			// the first state only says that a new connection came through, not that answers are quick again
			if (wsReady) cakanie = ACK_TIMEOUT;
			// late is not dead: what is still on its way gets its time again
			if (wsSent) cakajOdpoved();
			else dorucene();
			if (e.data === '?') return;
			if (typeof e.data === 'string') {
				const s = JSON.parse(e.data) as Stav;
				wsRev = s.rev;
				if (wsProg !== s.prog) wsProg = -1;
				const first = !wsReady;
				wsReady = true;
				if (wsSent) {
					const sent = wsSent;
					const curOd = od();
					const takenOver = typeof curOd === 'string' && !!s.zariadenie && s.zariadenie.id !== curOd;
					const sameState = (!sent.pos || (s.pos.song === sent.pos.song && s.pos.step === sent.pos.step))
						&& (sent.blank === undefined || s.blank === sent.blank);
					if (takenOver || (sent.prog !== undefined && s.prog !== sent.prog) || sameState) {
						dorucene();
						if ((takenOver || sameState) && unsent === sent) unsent = null;
					}
				}
				take(s);
				confirmProg();
				if (first || unsent) void flush();
			} else if (e.data instanceof ArrayBuffer) {
				const view = new Uint8Array(e.data);
				if (view.length !== 1 || !stav) return;
				const byte = view[0]!;
				// the answers come in the order the bytes went; the last one says the last press is there
				if (naCeste[0] === byte) naCeste.shift();
				if (wsSent && !naCeste.length) {
					if (unsent === wsSent) unsent = null;
					dorucene();
				}
				if (wsRev >= 0) wsRev++;
				if (wsRev >= 0 && wsRev < stav.rev) return;
				const decoded = decodeByte(program, byte);
				if (!decoded) {
					listen();
					return;
				}
				take({
					...stav,
					pos: decoded.pos ?? serverPos ?? stav.pos,
					blank: decoded.blank,
					rev: wsRev >= 0 ? wsRev : stav.rev + 1
				});
				if (unsent) void flush();
			}
		};
		sock.onerror = () => { /* onclose follows */ };
		sock.onclose = (ev) => {
			if (ws !== sock) return;
			const hadReady = wsReady;
			dropTransport();
			online = cerstva = false;
			if (closed || gone) return;
			if (ev.code === 4004) { gone = true; close(); return; }
			// WebSocket could not connect or delivered no state (blocked by proxy/network, or offline): try EventSource fallback
			if (!hadReady && ++wsZle >= (wsIsiel ? WS_POKUSY : 1)) return listenSse();
			void jeEste();
			if (navigator.onLine !== false) reconnectTimer = setTimeout(listen, 1000);
		};
	}
	// a tablet that slept has a stream that only looks open
	const woke = () => { if (document.visibilityState === 'visible') odznova(); };
	function close() {
		closed = true;
		dropTransport();
		clearInterval(retry);
		clearInterval(sklad);
		removeEventListener('online', odznova);
		removeEventListener('offline', onOffline);
		document.removeEventListener('visibilitychange', woke);
		online = false;
	}

	return {
		get stav() { return stav; },
		get program() { return program; },
		get online() { return online; },
		get zive() { return zive; },
		get gone() { return gone; },
		get error() { return error; },
		/** the songbooks of the place and when they were stored here, null while they are not */
		get zasoba() { return zasoba; },
		get stiahnute() { return stiahnute; },
		pick,
		open,
		close,
		go: (pos: Pos) => move({ pos, blank: false }),
		next: () => stav && mamSlajdy(stav) && move({ pos: nextPos(program, stav.pos), blank: false }),
		prev: () => stav && mamSlajdy(stav) && move({ pos: prevPos(program, stav.pos), blank: false }),
		blank: (on: boolean) => move({ blank: on }),
		ask,
		/** sends the moves that waited */
		posli: () => void flush(),
		forget: () => { try { localStorage.removeItem(KEY); } catch { /* nothing kept */ } }
	};
}
export type Live = ReturnType<typeof connect>;

// One live connection to a plátno, for the screen's page and for the controller. Moves are made here first and
// sent after: a press of Ďalej shows at once, and a screen without a network keeps going through the program it
// holds (the clicker by the projector). What was pressed meanwhile is sent when the server answers again.
import { kde, kopia, nextPos, prevPos, type Kopia, type Pos, type ProgSong, type Stav, type Zariadenie, type Zasoba } from './premietanie.ts';

// `co` is the song of `pos`, which finds it again when the order changed meanwhile; `kniha` is a songbook picked on
// the screen itself; `kedy` says since when the move waits
type Move = { pos?: Pos; co?: Kopia; blank?: boolean; kniha?: number; kedy?: number };
type Kept = { stav: Stav; program: ProgSong[]; prog: number; unsent?: Move | null };
// a move kept over a reload is sent only while the same Mass can still be on, not at the next one
const STILL_ON = 3 * 60 * 60 * 1000;
// everything the place's plátno can show, in a cache the worker's updates leave alone (service-worker/index.ts)
export const PLATNA = 'platna';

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
 *  while it is still to become the projector, the moves wait for that. */
export function connect(kod: string, role: 'platno' | 'ovladac' | 'hudobnik' | 'vystup', od: () => string | null | undefined = () => undefined) {
	const KEY = `partsheet.platno.${kod}`;
	let stav = $state<Stav | null>(null);
	let program = $state<ProgSong[]>([]);
	let online = $state(false);
	// the server says there is no such screen (it was let go, or its code ran out before anyone took it)
	let gone = $state(false);
	let error = $state('');
	// the prog the program held here belongs to
	let prog = -1;
	// a move made here the server has not taken yet
	let unsent: Move | null = null;
	let sending = false;
	let source: EventSource | null = null;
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
			keep();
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
			const res = await fetch(path, { cache: 'no-store' });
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
		zahodStare();
		// a songbook picked here waits to be sent: until then the screen goes by it, not by what the server has
		if (unsent?.kniha && stav) {
			stav = { ...s, kniha: stav.kniha, from: stav.from, queue: stav.queue, pos: stav.pos, blank: stav.blank };
			return keep();
		}
		// someone let the screen go while this page was open on it: its code is no more
		if (stav?.claimed && !s.claimed) { gone = true; close(); return; }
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

	async function flush() {
		zahodStare();
		const kto = od();
		if (sending || !unsent || kto === null) return;
		sending = true;
		const sent = unsent;
		const post = (op: object) => fetch(`/platno/${kod}/stav`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(op) });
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
			take(await res.json());
		} catch (e) {
			// sent again when the stream opens or the timer fires; a stream that only looks open is found out here
			// (fetch throws a TypeError when the server was not reached at all)
			if (online && e instanceof TypeError && Date.now() - pocuvaOd > 3000) listen();
		} finally {
			sending = false;
			if (unsent && unsent !== sent) void flush();
		}
	}

	function move(m: Move) {
		if (!stav) return;
		stav = { ...stav, ...m };
		unsent = { ...unsent, ...m, ...(m.pos && { co: kopia(stav.queue, m.pos.song) }), kedy: Date.now() };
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
		if (role === 'platno') {
			try {
				const kept: Kept | null = JSON.parse(localStorage.getItem(KEY) ?? 'null');
				if (kept?.stav) {
					stav = kept.stav;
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
			// after an error page (the server restarts, the tunnel is down) the browser gives up for good
			if (source?.readyState === EventSource.CLOSED) listen();
			void flush();
			// the songs of this program did not come the first time
			if (online && stav && stav.prog !== prog) void loadProgram();
		}, 3000);
		addEventListener('online', listen);
		addEventListener('offline', listen);
		document.addEventListener('visibilitychange', woke);
	}
	function listen() {
		source?.close();
		cerstva = false;
		pocuvaOd = Date.now();
		source = new EventSource(`/platno/${kod}/stav?ako=${role}`);
		source.addEventListener('stav', (e) => {
			online = true;
			take(JSON.parse((e as MessageEvent<string>).data));
		});
		source.onopen = () => {
			online = true;
			void flush();
			// the signal is back: the place can have other songbooks by now
			if (role === 'platno' && !cerstva) void loadZasoba();
		};
		// the browser connects again by itself; a screen that is gone answers 404 for good, which only a request shows
		source.onerror = () => {
			online = cerstva = false;
			void loadProgram();
		};
	}
	// a tablet that slept has a stream that only looks open
	const woke = () => { if (document.visibilityState === 'visible') listen(); };
	function close() {
		source?.close();
		source = null;
		clearInterval(retry);
		clearInterval(sklad);
		removeEventListener('online', listen);
		removeEventListener('offline', listen);
		document.removeEventListener('visibilitychange', woke);
		online = false;
	}

	return {
		get stav() { return stav; },
		get program() { return program; },
		get online() { return online; },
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

// One live connection to a plátno, for the screen's page and for the controller. Moves are made here first and
// sent after: a press of Ďalej shows at once, and a screen without a network keeps going through the program it
// holds (the clicker by the projector). What was pressed meanwhile is sent when the server answers again.
import { nextPos, prevPos, type Pos, type ProgSong, type Stav } from './premietanie.ts';

type Move = { pos?: Pos; blank?: boolean };
type Kept = { stav: Stav; program: ProgSong[]; prog: number };

export function connect(kod: string, role: 'platno' | 'ovladac') {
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

	// the screen remembers its program and its place across a reload without a network; a controller needs the server anyway
	const keep = () => {
		if (role !== 'platno' || !stav) return;
		try { localStorage.setItem(KEY, JSON.stringify({ stav, program, prog } satisfies Kept)); } catch { /* no storage: nothing kept */ }
	};

	async function loadProgram() {
		try {
			const res = await fetch(`/platno/${kod}/program.json`, { cache: 'no-store' });
			if (res.status === 404) { gone = true; close(); return; }
			if (!res.ok) return;
			const body: { prog: number; songs: ProgSong[] } = await res.json();
			program = body.songs;
			prog = body.prog;
			keep();
		} catch { /* no network: the program held here goes on */ }
	}

	function take(s: Stav) {
		if (stav && s.rev < stav.rev) return;
		// someone let the screen go while this page was open on it: its code is no more
		if (stav?.claimed && !s.claimed) { gone = true; close(); return; }
		// what was pressed here and not sent yet stays on top of what the server remembers
		stav = unsent ? { ...s, pos: unsent.pos ?? s.pos, blank: unsent.blank ?? s.blank } : s;
		if (s.prog !== prog) void loadProgram();
		keep();
	}

	async function flush() {
		if (sending || !unsent) return;
		sending = true;
		const sent = unsent;
		try {
			const res = await fetch(`/platno/${kod}/stav`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ op: 'set', ...sent }) });
			if (res.status === 404) { gone = true; close(); return; }
			if (!res.ok) throw new Error(String(res.status));
			if (unsent === sent) unsent = null;
			take(await res.json());
		} catch { /* sent again when the stream opens or the timer fires */ } finally {
			sending = false;
		}
		if (unsent && unsent !== sent) void flush();
	}

	function move(m: Move) {
		if (!stav) return;
		stav = { ...stav, ...m };
		unsent = { ...unsent, ...m };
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
				}
			} catch { /* a broken copy: wait for the server */ }
		}
		source = new EventSource(`/platno/${kod}/stav?ako=${role}`);
		source.addEventListener('stav', (e) => {
			online = true;
			take(JSON.parse((e as MessageEvent<string>).data));
		});
		source.onopen = () => {
			online = true;
			void flush();
		};
		// the browser connects again by itself; a screen that is gone answers 404 for good, which only a request shows
		source.onerror = () => {
			online = false;
			void loadProgram();
		};
		retry = setInterval(() => void flush(), 3000);
	}
	function close() {
		source?.close();
		source = null;
		clearInterval(retry);
		online = false;
	}

	return {
		get stav() { return stav; },
		get program() { return program; },
		get online() { return online; },
		get gone() { return gone; },
		get error() { return error; },
		open,
		close,
		go: (pos: Pos) => move({ pos, blank: false }),
		next: () => stav && move({ pos: nextPos(program, stav.pos), blank: false }),
		prev: () => stav && move({ pos: prevPos(program, stav.pos), blank: false }),
		blank: (on: boolean) => move({ blank: on }),
		ask,
		forget: () => { try { localStorage.removeItem(KEY); } catch { /* nothing kept */ } }
	};
}
export type Live = ReturnType<typeof connect>;

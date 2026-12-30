// The tune on the guitar and the ukulele: which string and fret each note is played on, where the capo goes, and the
// bass and chord notes a chosen style adds under it. The melody is never changed, only moved to where it is easy to
// play; every hand position it asks for can be held (see `holdable`), what cannot is left out.
import { chordOf, moveChord, withChords, type Chord } from './harmony.ts';
import { struck, type Struck, type Tune } from './tune.ts';

export type Strung = {
	id: 'gitara' | 'ukulele';
	/** open strings from the highest line of the tab down */
	tuning: readonly number[];
	names: readonly string[];
	frets: number;
	/** strings a bass note is played on */
	basses: readonly number[];
	capos: readonly number[];
	/** how far the tune may move, in semitones: whole octaves on the guitar (the capo does the rest), any key on the
	 * ukulele, whose two octaves are too short for many tunes where they are written */
	moves: readonly number[];
};
export const GUITAR: Strung = { id: 'gitara', tuning: [64, 59, 55, 50, 45, 40], names: ['e', 'h', 'g', 'D', 'A', 'E'], frets: 12, basses: [5, 4, 3], capos: [0, 1, 2, 3, 4, 5, 6, 7], moves: [-12, 0, 12] };
export const UKULELE: Strung = { id: 'ukulele', tuning: [69, 64, 60, 67], names: ['A', 'E', 'C', 'g'], frets: 12, basses: [], capos: [0], moves: Array.from({ length: 30 }, (_, i) => i - 14) };

export const STYLES = [
	{ id: 'melodia', label: 'len melódia', on: ['gitara', 'ukulele'] },
	{ id: 'basy', label: 's basom', on: ['gitara'] },
	{ id: 'vybrnkavanie', label: 'vybrnkávanie', on: ['gitara', 'ukulele'] },
	{ id: 'umca', label: 'bas a akord', on: ['gitara'] },
	{ id: 'akordy', label: 's akordmi', on: ['ukulele', 'gitara'] }
] as const;
export type StyleId = (typeof STYLES)[number]['id'];

export type Pos = { string: number; fret: number };
export type Pluck = Pos & { melody: boolean };
export type TabSlot = { at: number; len: number; plucks: Pluck[]; held?: boolean; lyric?: string; chord?: string };
export type TabBar = { slots: TabSlot[]; len: number; from: number; beat: number; full: number; repeatStart?: boolean; repeatEnd?: boolean; end?: boolean; ending?: string };
export type Tab = { bars: TabBar[]; capo: number; made: boolean; strings: number; names: readonly string[]; shift: number };

/** Can one hand hold these at once: within four frets (five high up the neck), with at most four fingers, one of which
 * may lie across the strings at the lowest fret. */
export function holdable(ps: Pos[]): boolean {
	const fretted = ps.filter((p) => p.fret > 0);
	if (!fretted.length) return true;
	const low = Math.min(...fretted.map((p) => p.fret));
	const high = Math.max(...fretted.map((p) => p.fret));
	if (high - low > (low >= 5 ? 4 : 3)) return false;
	const atLow = fretted.filter((p) => p.fret === low);
	// a barre cannot cover a string that has to ring open
	const across = atLow.length > 1 && !ps.some((p) => p.fret === 0 && p.string > Math.min(...atLow.map((x) => x.string)) && p.string < Math.max(...atLow.map((x) => x.string)));
	return fretted.length - (across ? atLow.length - 1 : 0) <= 4;
}

type Shape = { frets: (number | null)[]; cost: number };
const mod = (n: number) => ((n % 12) + 12) % 12;
const shapesOf = new Map<string, Shape[]>();

/** The easiest ways to hold a chord, open strings first. */
export function shapes(c: Chord, on: Strung, most = 5): Shape[] {
	const id = `${on.id} ${c.bass} ${c.tones.join()}`;
	const known = shapesOf.get(id);
	if (known) return known;
	const found = new Map<string, Shape>();
	const n = on.tuning.length;
	for (let from = 1; from <= 7; from++) {
		const options = on.tuning.map((open) => {
			const o: (number | null)[] = [null];
			for (const f of [0, from, from + 1, from + 2, from + 3]) if (c.tones.includes(mod(open + f))) o.push(f);
			return o;
		});
		const walk = (i: number, frets: (number | null)[]) => {
			if (i < n) { for (const f of options[i]!) walk(i + 1, [...frets, f]); return; }
			const ps = frets.flatMap((fret, string) => (fret === null ? [] : [{ string, fret }]));
			if (ps.length < Math.min(n, 4) || !holdable(ps)) return;
			// only low strings are left out, never one in the middle
			const last = Math.max(...ps.map((p) => p.string));
			if (ps.length !== last + 1) return;
			const pcs = new Set(ps.map((p) => mod(on.tuning[p.string]! + p.fret)));
			// a fifth may be missing, the rest is what makes the chord
			if (c.tones.some((t, k) => k !== 2 && !pcs.has(t))) return;
			if (on.basses.length && mod(on.tuning[last]! + ps.find((p) => p.string === last)!.fret) !== c.bass) return;
			const fretted = ps.filter((p) => p.fret > 0);
			const low = Math.min(...fretted.map((p) => p.fret), 99);
			const barre = fretted.length > 4 || (fretted.filter((p) => p.fret === low).length > 1 && fretted.length === ps.length && n > 4);
			const cost = fretted.length * 0.5 + (barre ? 3 : 0) + Math.max(0, ...fretted.map((p) => p.fret)) * 0.5 + (n - ps.length) * 0.4 + (pcs.size < c.tones.length ? 0.8 : 0);
			found.set(frets.join(), { frets, cost });
		};
		walk(0, []);
	}
	const best = [...found.values()].sort((a, b) => a.cost - b.cost).slice(0, most);
	shapesOf.set(id, best);
	return best;
}

type State = { pos: Pos; shape: Shape | null };
type Plan = { path: State[]; cost: number };

const NO_SHAPE: Shape[] = [];

/** The cheapest way through the melody: for each note a place on the neck and, with chords, the shape the hand holds. */
function plan(notes: Struck[], segments: { chord: Chord | null; seg: number }[], on: Strung, move: number, accompany: boolean): Plan | null {
	const places = notes.map((n) => on.tuning.flatMap((open, string) => {
		const fret = n.midi + move - open;
		return fret >= 0 && fret <= on.frets ? [{ string, fret }] : [];
	}));
	if (places.some((p) => !p.length)) return null;
	const place = (p: Pos) => p.fret * 0.12 + (p.fret > 4 ? (p.fret - 4) * 0.35 : 0) + (accompany && on.basses.length ? (p.string > 2 ? (p.string - 2) * 1.4 : 0) : 0);
	const under = (s: Shape, p: Pos) => {
		if (s.frets[p.string] === p.fret) return 0;
		const low = s.frets.map((fret, string) => ({ string, fret })).filter((x): x is Pos => x.fret !== null && x.string > p.string).slice(-1);
		return holdable([...low, p]) ? 0.6 + (p.fret ? 0.15 : 0) : 2.6;
	};
	const states = notes.map((_, i): State[] => {
		const c = segments[i]!.chord;
		const list = accompany && c ? shapes(c, on) : NO_SHAPE;
		return places[i]!.flatMap((pos): State[] => (list.length ? list.map((shape) => ({ pos, shape })) : [{ pos, shape: null }]));
	});
	const own = (s: State) => place(s.pos) + (s.shape ? s.shape.cost * 0.12 + under(s.shape, s.pos) : 0);
	let costs = states[0]!.map(own);
	const back: number[][] = [];
	for (let i = 1; i < notes.length; i++) {
		const same = segments[i]!.seg === segments[i - 1]!.seg;
		const quick = notes[i]!.at - notes[i - 1]!.at < 420 ? 1.5 : 1;
		const from: number[] = [];
		costs = states[i]!.map((s, j) => {
			let best = Infinity;
			let at = 0;
			states[i - 1]!.forEach((p, k) => {
				if (same && p.shape !== s.shape) return;
				const jump = p.pos.fret && s.pos.fret ? Math.max(0, Math.abs(p.pos.fret - s.pos.fret) - 2) * 0.7 + Math.abs(p.pos.fret - s.pos.fret) * 0.1 : 0;
				const v = costs[k]! + (jump + Math.max(0, Math.abs(p.pos.string - s.pos.string) - 1) * 0.2) * quick;
				if (v < best) { best = v; at = k; }
			});
			from[j] = at;
			return best + own(s);
		});
		back.push(from);
	}
	const cost = Math.min(...costs);
	let at = costs.indexOf(cost);
	const path = [states.at(-1)![at]!];
	for (let i = back.length - 1; i >= 0; i--) path.unshift(states[i]![(at = back[i]![at]!)]!);
	return { path, cost };
}

/** The tune as a tab. `style` says what is played under it; `capo` keeps the capo where the player wants it. */
export function arrange(source: Tune, on: Strung, style: StyleId, capo?: number): Tab | null {
	const { tune, made } = withChords(source);
	const notes = struck(tune);
	if (!notes.length) return null;
	const accompany = style !== 'melodia';
	const starts: number[] = [];
	tune.bars.reduce((t, b) => (starts.push(t), t + b.len), 0);
	const total = starts.at(-1)! + tune.bars.at(-1)!.len;
	const changes = tune.bars.flatMap((b, i) => b.chords.map((c) => ({ at: starts[i]! + c.at, name: c.name })));

	let best: (Plan & { capo: number; move: number; segs: { at: number; name: string; chord: Chord }[] }) | null = null;
	const tries = (capo === undefined ? on.capos : [capo]).flatMap((c) => on.moves.map((by) => ({ c, by })));
	for (const { c, by } of tries) {
		const segs = changes.map((x) => { const name = moveChord(x.name, by - c); return { at: x.at, name, chord: chordOf(name)! }; });
		const segments = notes.map((n) => {
			const seg = segs.findLastIndex((s) => s.at <= n.at);
			return { seg, chord: segs[seg]?.chord ?? null };
		});
		const p = plan(notes, segments, on, by - c, accompany);
		if (!p) continue;
		// a capo or another key is worth it when it saves real work, not for one note
		const cost = p.cost / notes.length + c * 0.045 + (c ? 0.12 : 0) + (by % 12 ? 0.35 : 0);
		if (!best || cost < best.cost) best = { ...p, cost, capo: c, move: by - c, segs };
	}
	if (!best) return null;

	// everything that is struck, by when: the melody first, then what the style adds where the hand can hold it
	type Hit = Pluck & { until: number };
	const at = new Map<number, { plucks: Hit[]; lyric?: string }>();
	notes.forEach((n, i) => at.set(n.at, { plucks: [{ ...best.path[i]!.pos, melody: true, until: n.at + n.len }], ...(n.lyric && { lyric: n.lyric }) }));
	const all: { at: number; hit: Hit }[] = notes.map((n, i) => ({ at: n.at, hit: at.get(n.at)!.plucks[0]! }));
	const melodyAt = (t: number) => { const i = notes.findLastIndex((n) => n.at <= t); return i >= 0 && t < notes[i]!.at + notes[i]!.len ? i : -1; };
	const shapeAt = (t: number): Shape | null => {
		const seg = best.segs.findLastIndex((s) => s.at <= t);
		if (seg < 0) return null;
		const end = best.segs[seg + 1]?.at ?? total;
		const i = notes.findIndex((n) => n.at >= best.segs[seg]!.at && n.at < end);
		return (i >= 0 ? best.path[i]!.shape : null) ?? shapes(best.segs[seg]!.chord, on)[0] ?? null;
	};
	const pitch = (p: Pos) => on.tuning[p.string]! + p.fret;
	/** Adds a note unless its string is taken or the hand cannot reach it together with all that sounds then. */
	const add = (t: number, until: number, p: Pos, under = true): boolean => {
		const sounding = all.filter((x) => x.at < until && x.hit.until > t);
		if (sounding.some((x) => x.hit.string === p.string && (x.at >= t || x.hit.melody))) return false;
		if (under && sounding.some((x) => x.hit.melody && pitch(x.hit) <= pitch(p))) return false;
		const others = sounding.filter((x) => x.hit.string !== p.string);
		// each moment the note lasts through, with what sounds then
		for (const m of [t, ...others.map((x) => x.at).filter((x) => x > t)]) {
			if (!holdable([p, ...others.filter((x) => x.at <= m && x.hit.until > m).map((x) => x.hit)])) return false;
		}
		// the string rings until it is struck again
		for (const x of all) if (x.hit.string === p.string && x.hit.until > t && x.at < t) x.hit.until = t;
		const hit: Hit = { ...p, melody: false, until };
		all.push({ at: t, hit });
		const slot = at.get(t) ?? { plucks: [] };
		slot.plucks.push(hit);
		at.set(t, slot);
		return true;
	};

	if (accompany) tune.bars.forEach((b, i) => {
		const full = b.full || b.len;
		const beats: number[] = [];
		for (let t = 0; t < full; t += b.beat) beats.push(t - b.from);
		const inBar = (t: number) => t >= 0 && t < b.len;
		const abs = (t: number) => starts[i]! + t;
		const chordAt = (t: number) => best.segs.findLast((s) => s.at <= abs(t))?.chord;
		const bassNote = (t: number, until: number, fifth: boolean): boolean => {
			const c = chordAt(t);
			const s = shapeAt(abs(t));
			if (!c || !s || !on.basses.length) return false;
			const want = fifth ? c.tones[2]! : c.bass;
			const options: Pos[] = [];
			for (const string of on.basses) {
				const f = s.frets[string];
				if (f !== null && f !== undefined && mod(on.tuning[string]! + f) === want) options.unshift({ string, fret: f });
				for (let fret = 0; fret <= 4; fret++) if (mod(on.tuning[string]! + fret) === want) options.push({ string, fret });
			}
			// held for its whole time where the hand can, else only as long as the note above it
			for (const end of [until, t + 420]) for (const p of options) if (add(abs(t), abs(Math.min(end, until)), p)) return true;
			return false;
		};
		const chordHit = (t: number, until: number, strings: number) => {
			const s = shapeAt(abs(t));
			if (!s) return;
			const m = melodyAt(abs(t));
			const top = m < 0 ? -1 : best.path[m]!.pos.string;
			let n = 0;
			s.frets.forEach((fret, string) => { if (fret !== null && string > top && n < strings && (!on.basses.length || string < 5) && add(abs(t), abs(until), { string, fret })) n++; });
		};
		const waltz = beats.length === 3;
		const strong = beats.filter((_, k) => (waltz ? k === 0 : beats.length >= 4 ? k % 2 === 0 : true));
		if (style === 'basy' || style === 'vybrnkavanie') strong.forEach((t, k) => {
			if (inBar(t)) bassNote(t, Math.min(strong[k + 1] ?? b.len, b.len), k % 2 === 1 && !best.segs.some((s) => s.at === abs(t))) || (k % 2 === 1 && bassNote(t, Math.min(strong[k + 1] ?? b.len, b.len), false));
		});
		if (style === 'umca') {
			// "um" is the bass, "ca" the chord: in a waltz um-ca-ca, in 2/4 a half of a beat each
			const polka = beats.length <= 2 && !waltz;
			const step = polka ? b.beat / b.split : b.beat;
			beats.forEach((t, k) => {
				if (polka) {
					if (inBar(t)) bassNote(t, t + step, k % 2 === 1 && !best.segs.some((s) => s.at === abs(t)));
					// in 6/8 one light chord on the last eighth of the beat; two would drown the tune
					const j = b.split - 1;
					if (inBar(t + j * step)) chordHit(t + j * step, t + b.beat, 2);
				} else if (inBar(t)) {
					if (waltz ? k === 0 : k % 2 === 0) bassNote(t, t + step, k === 2 && !best.segs.some((s) => s.at === abs(t)));
					else chordHit(t, t + step, 2);
				}
			});
		}
		if (style === 'akordy') {
			const hits = new Set([...strong.filter(inBar), ...b.chords.map((c) => c.at)]);
			for (const t of [...hits].sort((x, y) => x - y)) chordHit(t, Math.min(b.len, t + b.beat), 6);
		}
		if (style === 'vybrnkavanie') {
			const step = b.beat / b.split;
			let turn = 0;
			/** the next string of the chord under the melody, up and down over them */
			const inner = (t: number): boolean => {
				const s = shapeAt(abs(t));
				if (!s) return false;
				const m = melodyAt(abs(t));
				const top = m < 0 ? 0 : best.path[m]!.pos.string + 1;
				const under = s.frets.flatMap((fret, string) => (fret !== null && string >= top && string <= (on.basses.length ? 4 : 3) ? [{ string, fret }] : []));
				for (let tries = 0; tries < under.length; tries++) {
					if (add(abs(t), abs(t) + step, under[(turn + tries) % under.length]!)) { turn += tries + 1; return true; }
				}
				return false;
			};
			let picked = 0;
			for (let t = beats[0]!; t < b.len; t += step) {
				if (!inBar(t)) continue;
				const beatAt = beats.indexOf(t);
				if (beatAt >= 0 && !on.basses.length && strong.includes(t) && at.get(abs(t))?.plucks.length === 1) chordHit(t, t + step, 1);
				if (at.has(abs(t)) || (beatAt >= 0 && !on.basses.length && strong.includes(t) && melodyAt(abs(t)) < 0)) { if (!at.has(abs(t))) chordHit(t, t + step, 1); continue; }
				if (inner(t)) picked++;
			}
			// a tune in quick notes leaves no gap: a string is picked together with its light notes
			if (!picked) for (const t of beats) if (inBar(t + step)) inner(t + step);
		}
	});

	const bars = tune.bars.map((b, i): TabBar => {
		const from = starts[i]!;
		const times = [...at.keys()].filter((t) => t >= from && t < from + b.len).sort((x, y) => x - y);
		const chords = best.segs.filter((s) => s.at >= from && s.at < from + b.len);
		// a note held over the bar line, a rest at the start and a chord that changes under a long note need a place too
		const marks = [...new Set([from, ...times, ...chords.map((c) => c.at), ...b.notes.filter((n) => n.midi === null && !melodyIn(n.at + from)).map((n) => n.at + from)])].sort((x, y) => x - y);
		function melodyIn(t: number) { return at.has(t); }
		const slots = marks.map((t, k): TabSlot => {
			const hit = at.get(t);
			const over = t === from && !hit ? melodyAt(t) : -1;
			const chord = chords.find((c) => c.at === t)?.name;
			return {
				at: t - from, len: (marks[k + 1] ?? from + b.len) - t,
				plucks: hit ? hit.plucks.map(({ string, fret, melody }) => ({ string, fret, melody })).sort((x, y) => x.string - y.string) : over >= 0 ? [{ ...best.path[over]!.pos, melody: true }] : [],
				...(over >= 0 && { held: true }), ...(hit?.lyric && { lyric: hit.lyric }), ...(chord && { chord })
			};
		});
		const { len, beat, full, repeatStart, repeatEnd, end, ending } = b;
		return { slots, len, from: b.from, beat, full, ...(repeatStart && { repeatStart }), ...(repeatEnd && { repeatEnd }), ...(end && { end }), ...(ending && { ending }) };
	});
	return { bars, capo: best.capo, made: made && changes.length > 0, strings: on.tuning.length, names: on.names, shift: best.move };
}

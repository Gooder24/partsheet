import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { all, dbFile, one } from './db.ts';
import { now, subor } from './subor.ts';
import type { User } from './auth.ts';
import { BELONGS } from './manager.ts';
import { programy } from './programStore.ts';
import { songbookKeys } from './songbookKeys.ts';
import { keyOf, normalSteps, stepsTo } from '#lib/key.ts';
import { posunAkordy, type ProgAkordy } from '#lib/akordy.ts';
import { breakLine, draftSlides, parseSlides, stepsOf } from '#lib/slides.ts';
import { datum, denSlavenia } from '#lib/program/den.ts';
import { krokyModlitby, VSETKY_MODLITBY } from '#lib/program/ruzenec.ts';
import { cistyText, cisloTextu, slovo, textCisla } from './texty.ts';
import jksRaw from '#lib/program/jks.json?raw';
import { BYTE_BLANK_OFF, BYTE_BLANK_ON, DEFAULT_LOOK, decodeByte, encodePos, kde, kopia, type Background, type Kopia, type Look, type Pos, type ProgSong, type Stav, type Zariadenie, type Zasoba } from '#lib/premietanie.ts';
import { oznam } from './oznamenia.ts';
import { SITE } from '#lib/web.ts';
import { miesto, miestoPlatna, nastavPlatno, spevnikyKde, spevnikyPlatna } from './spolocenstva.ts';

// Premietanie keeps two files next to the database, which the sync rebuilds but never touches (as song-notes.json):
// data/song-slides.json  { "<song id>": { text, by, at } }: the slides of a song once someone fixed them by hand;
//                        a song without an entry is projected from a draft made of its source (lib/slides.ts)
// data/platna.json       the screens people took over, each with its program, its look and where it stands, so a
//                        screen comes back to the same slide after the server or the box by the projector restarts
// and data/pozadia/ with the one picture or video each screen was given as its background (<code>-<random>.<ext>)
const backgrounds = path.join(path.dirname(dbFile), 'pozadia');

// ---- slides ----

type Saved = { text: string; by: string; at: string };
const slidesFile = subor<Record<string, Saved>>('song-slides.json', {});

/** The slides someone saved for a song, null while it is projected from the draft. */
export const savedSlides = (songId: number): Saved | null => slidesFile.read()[songId] ?? null;

/** A zápis as it is kept: line ends and spaces tidied, at most a song's worth of text. */
export function cleanSlides(text: string): string | null {
	const out = text.replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
	return out && out.length <= 30_000 ? out + '\n' : null;
}

/** Saves the slides of a song; null goes back to the draft. Every screen with the song in its program reloads it. */
export function saveSlides(songId: number, text: string | null, by: string) {
	const everything = slidesFile.read();
	if (text) everything[songId] = { text, by, at: now() };
	else delete everything[songId];
	slidesFile.write(everything);
	songChanged(songId);
}

// ---- screens ----

type Screen = { code: string; name: string; owner: number | null; created: string; from: string | null; queue: number[]; pos: Pos;
	blank: boolean; look: Look; rev: number; prog: number; zariadenie: Zariadenie | null; kniha: number | null; hra?: string;
	/** the keys songs are played in here, over the ones of the songbook; `ton` counts their changes */
	tony?: Record<number, string>; ton?: number };
type Role = 'platno' | 'ovladac';
type Sub = { role: Role; send: (s: Stav, byte?: number) => void };

// without 0, O, 1, I and L: the code is read off a screen across a church and typed into a tablet
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE = /^[A-Z2-9]{6}$/;
// a screen nobody took over is forgotten after a day, and there are never more than this many waiting
const UNCLAIMED_FOR = 24 * 60 * 60 * 1000;
const MAX_UNCLAIMED = 300;
const MAX_QUEUE = 200;

const screens = new Map<string, Screen>();
const waitingSince = new Map<string, number>();
const subs = new Map<string, Set<Sub>>();
// step count per song for a screen's current `prog`, so 1-byte moves avoid querying SQLite
const stepCache = new Map<string, { prog: number; counts: number[] }>();
const screensFile = subor<Screen[]>('platna.json', []);
// A song can change in the database while the server does not run, and a page still holds the program from before. A byte
// names a place by counting the slides, so after every start the pages load their program anew: its number jumps.
const START = Math.floor(Date.now() / 1000);
for (const s of screensFile.read()) screens.set(s.code, { ...s, prog: Math.max(s.prog + 1, START), zariadenie: s.zariadenie ?? null, kniha: s.kniha ?? null, look: { ...DEFAULT_LOOK, ...s.look } });

const persist = () => screensFile.write([...screens.values()].filter((s) => s.owner !== null));
export const cleanCode = (raw: string) => {
	const code = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
	return CODE.test(code) ? code : null;
};

// The address the musicians get by a QR code and in Spevníky. Whoever has a screen's code moves its words, so they get
// another one, which only reads: small letters, so it is never taken for a code.
const HRA = /^[a-z2-9]{10}$/;
export const lenCita = (id: string) => HRA.test(id);
function hraOf(s: Screen) {
	if (!s.hra) {
		s.hra = Array.from(crypto.randomBytes(10), (b) => ALPHABET[b % ALPHABET.length]).join('').toLowerCase();
		persist();
	}
	return s.hra;
}
/** The screen of a code, or of the address that only reads. */
const najdi = (id: string) => (lenCita(id) ? [...screens.values()].find((s) => s.owner !== null && s.hra === id) : screens.get(id));

const miestoOf = (code: string) => { const m = miestoPlatna(code); return m && { id: m.id, meno: m.meno }; };
const stavOf = (s: Screen): Stav => ({ name: s.name, miesto: miestoOf(s.code), zariadenie: s.zariadenie, kniha: s.kniha, claimed: s.owner !== null, rev: s.rev, prog: s.prog, ton: s.ton ?? 0, from: s.from, queue: s.queue, pos: s.pos,
	blank: s.blank, look: s.look, outputs: obrazovky(s), hra: s.owner === null ? null : hraOf(s) });
const obrazovky = (s: Screen) => [...(subs.get(s.code) ?? [])].filter((x) => x.role === 'platno').length;

function stepsCounts(s: Screen): number[] {
	const hit = stepCache.get(s.code);
	if (hit && hit.prog === s.prog) return hit.counts;
	const counts = songsOf(s).map((p) => p.steps.length);
	stepCache.set(s.code, { prog: s.prog, counts });
	return counts;
}

function tell(s: Screen, byte?: number) {
	const stav = stavOf(s);
	for (const sub of subs.get(s.code) ?? []) sub.send(stav, byte);
}
/** A change of the screen: everyone watching hears it, and a screen someone owns is written down. */
function changed(s: Screen, program = false, byte?: number) {
	s.rev++;
	if (program) {
		s.prog++;
		stepCache.delete(s.code);
	}
	if (s.owner !== null) persist();
	tell(s, byte);
}

/** A new screen that shows its code and waits for someone to take it over. */
export function newScreen(): string {
	const old = Date.now() - UNCLAIMED_FOR;
	for (const [code, since] of waitingSince) {
		if (since < old || waitingSince.size > MAX_UNCLAIMED) { waitingSince.delete(code); if (screens.get(code)?.owner === null) screens.delete(code); }
	}
	let code = '';
	do code = Array.from(crypto.randomBytes(6), (b) => ALPHABET[b % ALPHABET.length]).join(''); while (screens.has(code));
	screens.set(code, { code, name: '', owner: null, created: now(), from: null, queue: [], pos: { song: -1, step: -1 }, blank: false, look: { ...DEFAULT_LOOK }, rev: 0, prog: 0, zariadenie: null, kniha: null });
	waitingSince.set(code, Date.now());
	return code;
}

export const screenStav = (code: string): Stav | null => {
	const s = najdi(code);
	return s ? stavOf(s) : null;
};

/** Current program version of a screen (by code or read-only address), null when gone. */
export const screenProg = (id: string): number | null => najdi(id)?.prog ?? null;

/** The screens someone runs: their own, for an admin everyone's; the ones of places are listed by their place. */
export function screensOf(user: User) {
	const kdeSu = new Set([...screens.keys()].filter((code) => miestoPlatna(code)));
	return [...screens.values()].filter((s) => s.owner !== null && !kdeSu.has(s.code) && (user.admin || s.owner === user.id))
		.map((s) => ({ code: s.code, name: s.name, songs: s.queue.length, from: s.from, outputs: stavOf(s).outputs, mine: s.owner === user.id }))
		.sort((a, b) => a.name.localeCompare(b.name, 'sk'));
}

// when a screen was last moved, or someone began to project on it; one left on after a Mass is not being projected
const pohlo = new Map<string, number>();
const ESTE_IDE = 3 * 60 * 60 * 1000;
/**
 * What is being projected now, for Spevníky, each with the musicians' address that only reads. Someone signed in hears
 * of all of it; everyone else of the places alone, and only while every song of the program is public.
 */
export function terazSaPremieta(user: User | null) {
	return [...screens.values()].filter((s) => s.owner !== null && s.queue.length && Date.now() - (pohlo.get(s.code) ?? 0) < ESTE_IDE && obrazovky(s)
		&& (user || (!SITE.hostTexty && miestoPlatna(s.code) && verejne(s.queue)))).map((s) => ({ hra: hraOf(s), name: s.name, from: s.from }));
}
const verejne = (queue: number[]) => {
	const ids = queue.filter((id) => id > 0);
	return !ids.length || !all(`SELECT id FROM songs WHERE public = 0 AND id IN (${ids.map(() => '?').join(',')})`, ...ids).length;
};

/** Takes over the screen that shows this code. Whoever is signed in and has the code runs it afterwards. */
export function claim(code: string, user: User, name: string): string | null {
	const s = screens.get(code);
	if (!s) return 'Plátno s takým kódom teraz nečaká. Pozri, či je stránka /platno na obrazovke otvorená, a opíš kód z nej.';
	const title = name.replace(/\s+/g, ' ').trim().slice(0, 60);
	if (s.owner === null) {
		s.owner = user.id;
		s.name = title || 'Plátno';
		waitingSince.delete(code);
	} else if (title && (user.admin || s.owner === user.id)) s.name = title;
	changed(s);
	return null;
}

// ---- the screen of a place ----

/** The plátno of a place, made the first time someone needs it. It stays with the place whichever device projects. */
export function platnoMiesta(miestoId: number, user: User): string | null {
	const m = miesto(miestoId);
	if (!m) return null;
	if (m.platno && screens.has(m.platno)) return m.platno;
	const code = newScreen(), s = screens.get(code)!;
	Object.assign(s, { owner: user.id, name: m.meno });
	waitingSince.delete(code);
	nastavPlatno(miestoId, code);
	// the nearest programme or the newest songbook of the place is there from the start, else one its people carry along
	const tu = new Set(spevnikyKde({ miesto: miestoId }).map((b) => b.id)), smie = new Set(spevnikyPlatna(miestoId)), knihy = songbooksToLoad();
	const prvy = knihy.find((b) => tu.has(b.id)) ?? knihy.find((b) => smie.has(b.id));
	changed(s);
	if (prvy) spevnikZmeneny(prvy.id);
	return code;
}
/** What the place's page says about its projector. */
export function premietacMiesta(miestoId: number) {
	const m = miesto(miestoId), s = m?.platno ? screens.get(m.platno) : undefined;
	return s ? { kod: s.code, hra: hraOf(s), zariadenie: s.zariadenie, outputs: stavOf(s).outputs, from: s.from, piesni: s.queue.length } : null;
}
/** A screen that shows a code (/platno) becomes the projector of a place: its page goes over to the place's plátno. */
export function dajMiestu(code: string, miestoId: number, user: User): string | null {
	const s = screens.get(code), to = s?.owner === null ? platnoMiesta(miestoId, user) : null;
	if (!s || !to) return 'Obrazovka s takým kódom teraz nečaká. Pozri, či je na nej otvorená stránka /platno, a opíš kód z nej.';
	for (const sub of subs.get(code) ?? []) sub.send({ ...stavOf(s), presun: to, rev: s.rev + 1 });
	screens.delete(code);
	waitingSince.delete(code);
	subs.delete(code);
	stepCache.delete(code);
	return null;
}
/** The place has another name, or is no more: its plátno follows. */
export function miestoZmenene(code: string | null, meno: string | null) {
	const s = code ? screens.get(code) : undefined;
	if (!s) return;
	if (meno) { s.name = meno; changed(s); } else zabudni(s);
}

/** Whether this user may let the screen go: whoever took it over, or an admin. */
export const ownsScreen = (code: string, user: User) => {
	const s = screens.get(code);
	return !!s && (user.admin || s.owner === user.id);
};

/** Lets a screen go: it shows a new code again and its program is forgotten. */
export function removeScreen(code: string, user: User): boolean {
	const s = screens.get(code);
	// the plátno of a place goes only with the place
	if (!s || miestoPlatna(code) || !ownsScreen(code, user)) return false;
	zabudni(s);
	return true;
}
function zabudni(s: Screen) {
	const { code } = s;
	screens.delete(code);
	persist();
	dropBackgrounds(code);
	// the pages still open on it hear that it is gone
	for (const sub of subs.get(code) ?? []) sub.send({ ...stavOf(s), claimed: false, name: '', rev: s.rev + 1 });
	subs.delete(code);
	stepCache.delete(code);
}

/** Watches a screen: `send` gets what it shows now and every change, until the returned function is called. */
export function subscribe(id: string, ako: Role, send: (s: Stav, byte?: number) => void): (() => void) | null {
	const s = najdi(id);
	if (!s) return null;
	const { code } = s, role = lenCita(id) ? 'ovladac' : ako;
	const sub = { role, send };
	if (!subs.has(code)) subs.set(code, new Set());
	subs.get(code)!.add(sub);
	// a screen that came or went changes the number the controller shows
	if (role === 'platno') tell(s);
	else send(stavOf(s));
	return () => {
		subs.get(code)?.delete(sub);
		const still = screens.get(code);
		if (role === 'platno' && still) tell(still);
	};
}

// ---- the program ----

// A program of a Mass or of worship also holds hymns of the JKS and prayers: in the queue, where a song is its id, a
// hymn is its number with a minus, a prayer -(10000 + its number) and a reading or someone's own text the number texty.ts
// gives it, so a queue stays a list of numbers.
const MODLITBA = 10_000;
let hymnsMap: Map<number, string> | null = null;
const getHymns = () => (hymnsMap ??= new Map((JSON.parse(jksRaw) as { n: number; t: string }[]).map((j) => [-j.n, j.t])));
const PRAYERS = new Map(Object.entries(VSETKY_MODLITBY).map(([kluc, m]) => [-(MODLITBA + m.cislo), { ...m, kluc }]));
function unsung(id: number): ProgSong | null {
	const hymn = getHymns().get(id), prayer = PRAYERS.get(id);
	const of = { id, drafted: false, problems: [] };
	// the words of a hymn are in the book people hold, the screen says which one to open
	if (hymn) return { ...of, title: hymn, artist: `JKS ${-id}`, steps: [{ label: 'JKS', note: '', lines: [`JKS ${-id}`, ...breakLine(hymn)], part: 1, of: 1 }] };
	return prayer ? { ...of, title: prayer.t, artist: prayer.omsa ? 'omša' : prayer.cislo > 100 ? 'ruženec' : 'modlitba', steps: krokyModlitby(prayer.kluc) } : textCisla(id);
}

/** The songs of a screen's program with their slides, as the screen's owner sees them (their private songs too). */
export function programOf(code: string): { prog: number; songs: ProgSong[] } | null {
	const s = najdi(code);
	if (!s) return null;
	const songs = songsOf(s), counts = songs.map((p) => p.steps.length), hit = stepCache.get(s.code);
	// a script changed a song in the database: everyone loads the program again, or a byte would mean two places
	if (hit?.prog === s.prog && hit.counts.join() !== counts.join()) changed(s, true);
	stepCache.set(s.code, { prog: s.prog, counts });
	return { prog: s.prog, songs };
}

function songsOf(s: Pick<Screen, 'queue' | 'owner'>): ProgSong[] {
	if (!s.queue.length) return [];
	const owner = s.owner === null ? null : one<{ id: number; is_admin: number }>('SELECT id, is_admin FROM users WHERE id = ?', s.owner);
	const rows = new Map(all<{ id: number; title: string; artist: string | null; content: string; public: number; owner_id: number | null }>(
		`SELECT id, title, artist, content, public, owner_id FROM songs WHERE id IN (${s.queue.map(() => '?').join(',')})`, ...s.queue).map((r) => [r.id, r]));
	const saved = slidesFile.read();
	return s.queue.map((id) => {
		const other = id < 0 ? unsung(id) : null;
		if (other) return other;
		const r = rows.get(id);
		// a song that is gone, or private to someone else, keeps its place so the others do not move under the operator
		if (!r || !(r.public || owner?.is_admin || r.owner_id === owner?.id)) return { id, title: 'Pieseň už nie je v spevníku', artist: null, steps: [], drafted: false, problems: [] };
		const parsed = parseSlides(saved[id]?.text ?? draftSlides(r.content));
		return { id, title: r.title, artist: r.artist, steps: stepsOf(parsed), drafted: !saved[id], problems: parsed.problems };
	});
}

/** The songs of a public songbook in the order they are projected in; null when there is no such songbook. */
function poradie(id: number): { name: string; ids: number[] } | null {
	const b = one<{ name: string; songs: string }>('SELECT name, songs FROM songbooks WHERE id = ? AND public = 1', id);
	if (!b) return null;
	const p = programy().get(id);
	// a programme goes as it was put together; of a songbook each song once, in its order, as its own page walks it
	const ids = p ? p.polozky.flatMap((x) => (x.druh === 'modlitba' && x.modlitba ? [-(MODLITBA + VSETKY_MODLITBY[x.modlitba]?.cislo)]
		: x.druh === 'slovo' && x.odkaz ? [cisloTextu({ odkaz: x.odkaz, zdroj: x.zdroj })] : x.druh === 'vlastny' ? (x.text ? [cisloTextu({ t: x.t, text: x.text, zdroj: x.zdroj })] : []) : x.id ? [x.id] : []))
		: [...new Set(b.songs.split(/[,;\s]+/).map((x) => x.match(/^\d+-(\d+)$/)).filter((m) => !!m).map((m) => Number(m[1])))];
	const known = exists(ids);
	return { name: b.name, ids: ids.filter((x) => known.has(x)).slice(0, MAX_QUEUE) };
}
const exists = (ids: number[]) => new Set([...ids.filter((id) => id < 0 && (PRAYERS.has(id) || getHymns().has(id) || !!textCisla(id))),
	...(ids.length ? all<{ id: number }>(`SELECT id FROM songs WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids).map((r) => r.id) : [])]);

// the song on the screen stays the song on the screen when the program around it changes
function requeue(s: Screen, ids: number[], from: string | null) {
	const at = kde(ids, kopia(s.queue, s.pos.song), s.pos.song);
	s.queue = ids.slice(0, MAX_QUEUE);
	s.from = from;
	s.pos = at >= 0 ? { song: at, step: s.pos.step } : { song: s.queue.length ? 0 : -1, step: -1 };
}

/**
 * A songbook or a programme was saved: every plátno loaded with it takes the new order and stays on the song it
 * shows, and the empty plátno of its place is loaded with it.
 */
export function spevnikZmeneny(id: number) {
	const b = poradie(id);
	if (!b) return;
	for (const s of screens.values()) {
		const m = s.queue.length ? null : miestoPlatna(s.code);
		if (s.kniha !== id && !(m && b.ids.length && spevnikyPlatna(m.id).includes(id))) continue;
		s.kniha = id;
		requeue(s, b.ids, b.name);
		changed(s, true);
	}
}

/** Everything the plátno of a place can show without the server: its songbooks in their order and their slides. */
export function zasobaOf(code: string): Zasoba | null {
	const s = screens.get(code), m = miestoPlatna(code);
	if (!s || !m) return null;
	const smie = new Set(spevnikyPlatna(m.id));
	const knihy = songbooksToLoad().filter((b) => smie.has(b.id)).flatMap((b) => { const p = poradie(b.id); return p?.ids.length ? [{ id: b.id, name: b.name, kedy: b.kedy ?? null, ids: p.ids }] : []; });
	// what is loaded now is there too, also when it came from a songbook of another place
	if (s.kniha && s.queue.length && !knihy.some((k) => k.id === s.kniha)) knihy.unshift({ id: s.kniha, name: s.from ?? '', kedy: null, ids: s.queue });
	const queue = [...new Set(knihy.flatMap((k) => k.ids))];
	return { knihy, piesne: Object.fromEntries(songsOf({ queue, owner: s.owner }).map((p) => [p.id, p])) };
}

/** The songs of a screen's program with chords, each in the key its songbook plays it in: what the musicians see. */
export function akordyOf(code: string): { prog: number; ton: number; songs: ProgAkordy[] } | null {
	const s = najdi(code);
	if (!s) return null;
	const keys = tonyOf(s);
	const ids = s.queue.filter((id) => id > 0);
	const rows = new Map((ids.length ? all<{ id: number; content: string; capo: number | null }>(`SELECT id, content, capo FROM songs WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids) : []).map((r) => [r.id, r]));
	return { prog: s.prog, ton: s.ton ?? 0, songs: songsOf(s).map((p) => {
		const r = rows.get(p.id);
		// a hymn, a prayer, and a song that is gone or private to someone else have only what is projected
		if (!r || !p.steps.length) return { id: p.id, title: p.title, artist: p.artist, key: null, kapo: 0, content: p.steps.map((x) => x.lines.join('\n')).join('\n\n') };
		const steps = keys[p.id] ? stepsTo(r.content, keys[p.id]) : null;
		return { id: p.id, title: p.title, artist: p.artist, key: keyOf(r.content, steps ?? 0), kapo: steps ? 0 : (r.capo ?? 0), content: steps ? posunAkordy(r.content, steps) : r.content };
	}) };
}

/** The key of each song that is not played as written: the songbook's, and what was changed here during the mass. */
const tonyOf = (s: Screen): Record<number, string> => ({ ...(s.kniha ? songbookKeys(s.kniha) : {}), ...s.tony });

/** A song or its slides changed: the screens that have it in their program fetch it again. */
export function songChanged(songId: number) {
	for (const s of screens.values()) if (s.queue.includes(songId)) changed(s, true);
}

const BACKGROUNDS = new Set<Background>(['cierna', 'obrazok', 'video', 'kamera']);
const VIDEO = /\.(mp4|webm|mov|m4v|ogv)(\?.*)?$/i;

export type Op =
	/** `co` is the song the move was made in, `od` the device that made it when it projects at the place */
	| { op: 'set'; pos?: Pos; co?: Kopia; blank?: boolean; od?: string }
	| { op: 'book'; id: number; od?: string }
	| { op: 'queue'; ids: number[] }
	/** a song, a hymn or a prayer by its number, else a reading or a text of one's own */
	| { op: 'add'; id: number }
	| { op: 'add'; odkaz: string }
	| { op: 'add'; t: string; text: string }
	| { op: 'add'; modlitba: string }
	/** a song of the program `o` semitones higher (lower when negative) than it is played now */
	| { op: 'ton'; id: number; o: number }
	| { op: 'look'; bg?: Background; url?: string; tma?: number; pismo?: number }
	| { op: 'name'; name: string }
	/** `pred`: how many ms ago it was asked for, on a device that had no signal till now */
	| { op: 'premietac'; id: string; meno: string; pred?: number };

// the phones of whoever projects hear of it; a box nobody is signed in on tells whoever made the plátno
const povedane = new Map<string, number>();
function povedzMobilom(s: Screen, user: User | null) {
	const kto = user?.id ?? s.owner;
	// the page opened again, or the same choice twice, is not news
	if (kto === null || Date.now() - (povedane.get(s.code) ?? 0) < 20_000) return;
	povedane.set(s.code, Date.now());
	void oznam(kto, { title: `Premietaš: ${s.name}`, body: 'Ťukni a prepínaj plátno z tohto mobilu.', url: `/premietanie/${s.code}` }, s.zariadenie?.id);
}

const int = (v: unknown) => (Number.isInteger(v) ? (v as number) : null);

/**
 * Does what a controller or the screen itself asked. Moving through the program and hiding the words is open to
 * whoever has the code (the clicker plugged into the box by the projector has no account); the program, the look
 * and the name need someone signed in. Returns the new state, or a sentence saying why not.
 */
export function apply(code: string, raw: unknown, user: User | null): Stav | string {
	const s = screens.get(code);
	if (!s) return 'Také plátno nie je.';
	const o = (raw ?? {}) as Record<string, unknown>;
	// another device projects here since: what this one did meanwhile without a signal is not for its plátno
	if (typeof o.od === 'string' && s.zariadenie && s.zariadenie.id !== o.od) return stavOf(s);
	if (o.op === 'set') {
		const prevPos = s.pos;
		const pos = o.pos as Partial<Pos> | undefined;
		if (pos) {
			const song = int(pos.song);
			const step = int(pos.step);
			if (song === null || step === null) return 'Neplatné miesto v programe.';
			const co = o.co as Partial<Kopia> | undefined;
			const id = int(co?.id);
			if (!s.queue.length) s.pos = { song: -1, step: -1 };
			// the order can have changed since the move was made: it goes to its song, and nowhere when that is gone
			else if (id === null || s.queue.includes(id)) {
				const at = id === null ? Math.min(Math.max(song, 0), s.queue.length - 1) : kde(s.queue, { id, n: int(co?.n) ?? 0, z: int(co?.z) ?? 0 }, song);
				s.pos = { song: at, step: Math.min(Math.max(step, -1), songsOf({ ...s, queue: [s.queue[at]] })[0].steps.length) };
			}
		}
		if (typeof o.blank === 'boolean') s.blank = o.blank;
		const posChanged = s.pos.song !== prevPos.song || s.pos.step !== prevPos.step;
		const byte = !posChanged && typeof o.blank === 'boolean'
			? (s.blank ? BYTE_BLANK_ON : BYTE_BLANK_OFF)
			: !s.blank
				? (encodePos(stepsCounts(s), s.pos) ?? undefined)
				: undefined;
		pohlo.set(s.code, Date.now());
		changed(s, false, byte);
		return stavOf(s);
	}
	if (o.op === 'premietac') {
		// the device that projects at the place from now on; the code is enough, as for a clicker
		const id = String(o.id ?? '');
		if (s.owner === null || !/^[\w-]{8,60}$/.test(id)) return 'Neznáme zariadenie.';
		const kedy = Date.now() - Math.max(0, Number(o.pred) || 0);
		// another one was turned on here after this one, only this one could not say so sooner
		if (s.zariadenie && s.zariadenie.id !== id && (s.zariadenie.kedy ?? 0) > kedy) return stavOf(s);
		pohlo.set(s.code, Date.now());
		s.zariadenie = { id, meno: String(o.meno ?? '').replace(/\s+/g, ' ').trim().slice(0, 40) || 'zariadenie', kedy };
		changed(s);
		povedzMobilom(s, user);
		return stavOf(s);
	}
	if (o.op === 'ton') {
		// whoever has the code: the one who plays need not be signed in. The words and the place on the plátno stay.
		const id = int(o.id) ?? 0, by = int(o.o) ?? 0;
		const r = id > 0 && s.queue.includes(id) ? one<{ content: string }>('SELECT content FROM songs WHERE id = ?', id) : undefined;
		if (!r) return 'Takú pieseň v programe nemáme.';
		const teraz = tonyOf(s)[id], key = keyOf(r.content, normalSteps((teraz ? (stepsTo(r.content, teraz) ?? 0) : 0) + by));
		if (!key) return 'Táto pieseň nemá akordy.';
		s.tony = { ...s.tony, [id]: key };
		s.ton = (s.ton ?? 0) + 1;
		changed(s);
		return stavOf(s);
	}
	// the tablet by the altar picks among the songbooks of its own place without signing in
	const m = o.op === 'book' ? miestoPlatna(code) : null;
	if (!user && !(m && spevnikyPlatna(m.id).includes(int(o.id) ?? 0))) return 'Na toto sa treba prihlásiť.';
	if (o.op === 'book') {
		const b = poradie(int(o.id) ?? 0);
		if (!b) return 'Taký spevník nemáme.';
		requeue(s, b.ids, b.name);
		s.kniha = int(o.id);
		s.tony = {};
		s.pos = { song: s.queue.length ? 0 : -1, step: -1 };
		s.blank = false;
		changed(s, true);
	} else if (o.op === 'queue') {
		const ids = Array.isArray(o.ids) ? o.ids.map(Number).filter((n) => Number.isInteger(n) && n !== 0) : null;
		if (!ids) return 'Program neprišiel celý, skús to znova.';
		const known = exists(ids);
		requeue(s, ids.filter((id) => known.has(id)), s.from);
		// no longer the songbook, but its songs are still played in its keys
		s.tony = tonyOf(s);
		s.kniha = null;
		changed(s, true);
	} else if (o.op === 'add') {
		const txt = typeof o.odkaz === 'string' ? slovo(o.odkaz.slice(0, 200)) : null, text = cistyText(o.text);
		if (typeof o.odkaz === 'string' && !txt) return 'Taký text nemáme.';
		const m = typeof o.modlitba === 'string' && Object.hasOwn(VSETKY_MODLITBY, o.modlitba) ? VSETKY_MODLITBY[o.modlitba] : null;
		const id = txt ? cisloTextu({ odkaz: txt.odkaz }) : m ? -(MODLITBA + m.cislo) : text ? cisloTextu({ t: String(o.t ?? '').replace(/\s+/g, ' ').trim().slice(0, 60), text }) : (int(o.id) ?? 0);
		if (!exists([id]).has(id)) return 'Takú pieseň nemáme.';
		// right after the song that is on now: that is where someone adds a song during the mass
		const ids = s.queue.slice();
		ids.splice(s.pos.song + 1, 0, id);
		requeue(s, ids, s.from);
		s.tony = tonyOf(s);
		s.kniha = null;
		changed(s, true);
	} else if (o.op === 'look') {
		const look = { ...s.look };
		if (typeof o.url === 'string') {
			const url = o.url.trim().slice(0, 500);
			if (url && !/^(https:\/\/|\/platno\/)/.test(url)) return 'Adresa pozadia má začínať https://.';
			look.url = url;
			// the file this screen was given before is of no use once another address took its place
			if (!url.startsWith(`/platno/${code}/pozadie/`)) dropBackgrounds(code);
			// an address says by its ending whether it is a video; an uploaded file says so itself
			if (url) look.bg = o.bg === 'video' || o.bg === 'obrazok' ? o.bg : VIDEO.test(url) ? 'video' : 'obrazok';
			else if (look.bg === 'obrazok' || look.bg === 'video') look.bg = 'cierna';
		} else if (typeof o.bg === 'string' && BACKGROUNDS.has(o.bg as Background)) look.bg = o.bg as Background;
		if ((look.bg === 'obrazok' || look.bg === 'video') && !look.url) return 'Najprv zadaj adresu obrázka alebo videa.';
		if (typeof o.tma === 'number' && Number.isFinite(o.tma)) look.tma = Math.min(80, Math.max(0, Math.round(o.tma)));
		if (typeof o.pismo === 'number' && Number.isFinite(o.pismo)) look.pismo = Math.min(100, Math.max(60, Math.round(o.pismo)));
		s.look = look;
		changed(s);
	} else if (o.op === 'name') {
		const name = String(o.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
		if (!name) return 'Plátno potrebuje meno.';
		s.name = name;
		changed(s);
	} else return 'Neznámy pokyn.';
	return stavOf(s);
}

/**
 * Applies a 1-byte move over WebSocket. Only writable by the screen's code (never `hra`), only while the sender has
 * confirmed the current `prog`, and only while another projector has not taken the place over (`od`).
 * Returns `{ ok: true }` on success, `{ ok: false, stav }` when ignored so the caller can resync, or null when gone.
 */
export function applyByte(code: string, byte: number, clientProg: number, od?: string): { ok: boolean; stav: Stav } | null {
	const s = screens.get(code);
	if (!s) return null;
	if (typeof od === 'string' && s.zariadenie && s.zariadenie.id !== od) return { ok: false, stav: stavOf(s) };
	if (clientProg !== s.prog) return { ok: false, stav: stavOf(s) };
	const move = decodeByte(stepsCounts(s), byte);
	if (!move) return { ok: false, stav: stavOf(s) };
	if (move.pos) s.pos = move.pos;
	s.blank = move.blank;
	pohlo.set(s.code, Date.now());
	changed(s, false, byte);
	return { ok: true, stav: stavOf(s) };
}

// ---- a background of one's own ----

const BG_TYPES: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', avif: 'image/avif',
	mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime' };
const BG_FILE = /^[A-Z2-9]{6}-[0-9a-f]{8}\.([a-z0-9]+)$/;
export const MAX_BACKGROUND = 200 * 1024 * 1024;

/** Removes the background files of a screen, all but `keep`. */
function dropBackgrounds(code: string, keep = '') {
	if (!fs.existsSync(backgrounds)) return;
	for (const f of fs.readdirSync(backgrounds)) if (f !== keep && (f.startsWith(`${code}-`) || f === `${code}.part`)) fs.rmSync(path.join(backgrounds, f), { force: true });
}

/**
 * One piece of a picture or a video the controller sends as the screen's background: the server takes bodies up to
 * 512 kB, so a file comes in pieces, each saying where in the file it starts. With the last piece the file becomes
 * the screen's background and the one before it goes. Returns how much has arrived, or a sentence saying why not.
 */
export function putBackground(code: string, user: User | null, name: string, size: number, at: number, piece: Uint8Array): { done: boolean; at: number } | string {
	const s = screens.get(code);
	if (!s || s.owner === null) return 'Také plátno nie je.';
	if (!user) return 'Na toto sa treba prihlásiť.';
	const ext = name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? '';
	if (!BG_TYPES[ext]) return 'Pozadie môže byť obrázok (JPG, PNG, WebP, AVIF) alebo video (MP4, WebM, MOV).';
	if (!Number.isInteger(size) || size <= 0 || size > MAX_BACKGROUND) return 'Súbor je priveľký, pozadie môže mať najviac 200 MB.';
	if (!Number.isInteger(at) || at < 0 || !piece.length || at + piece.length > size) return 'Nahrávanie sa pokazilo, skús to znova.';
	fs.mkdirSync(backgrounds, { recursive: true });
	const part = path.join(backgrounds, `${code}.part`);
	if (at === 0) fs.writeFileSync(part, piece);
	else if (!fs.existsSync(part) || fs.statSync(part).size !== at) return 'Nahrávanie sa prerušilo, skús to znova.';
	else fs.appendFileSync(part, piece);
	const have = at + piece.length;
	if (have < size) return { done: false, at: have };
	const file = `${code}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
	fs.renameSync(part, path.join(backgrounds, file));
	dropBackgrounds(code, file);
	s.look = { ...s.look, url: `/platno/${code}/pozadie/${file}`, bg: BG_TYPES[ext].startsWith('video/') ? 'video' : 'obrazok' };
	changed(s);
	return { done: true, at: have };
}

/** A screen's background file as it is served: open to whoever has the address, as the box by the projector has no account. */
export function backgroundFile(code: string, file: string): { path: string; type: string; size: number } | null {
	const ext = file.match(BG_FILE)?.[1];
	const full = path.join(backgrounds, file);
	if (!ext || !BG_TYPES[ext] || !file.startsWith(`${code}-`) || !fs.existsSync(full)) return null;
	return { path: full, type: BG_TYPES[ext], size: fs.statSync(full).size };
}

/** What a program can be loaded from: the Masses and worship of these days by their day, then the songbooks, newest first. */
export function songbooksToLoad(): { id: number; name: string; kedy?: string }[] {
	const l = all<{ id: number; name: string }>(`SELECT b.id, b.name FROM songbooks b WHERE b.public = 1 AND ${BELONGS} ORDER BY b.modified DESC`), p = programy();
	const dnes = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Bratislava' });
	const vzdialeny = (d: string) => Math.abs(Date.parse(d.slice(0, 10)) - Date.parse(dnes));
	return [
		// the nearest day on top: that is the one being prepared or sung
		...l.filter((b) => p.has(b.id)).map((b) => ({ ...b, d: denSlavenia(p.get(b.id)!), cas: p.get(b.id)!.cas ?? '' })).sort((a, b) => vzdialeny(a.d) - vzdialeny(b.d) || a.cas.localeCompare(b.cas))
			.map(({ id, name, d, cas }) => ({ id, name, kedy: `${datum(d)}${cas ? ` ${cas}` : ''}` })),
		...l.filter((b) => !p.has(b.id))
	];
}

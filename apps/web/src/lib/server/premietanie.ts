import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { all, dbFile, one } from './db.ts';
import type { User } from './auth.ts';
import { programy } from './programStore.ts';
import { breakLine, draftSlides, parseSlides, stepsOf, textSteps } from '#lib/slides.ts';
import { datum } from '#lib/program/den.ts';
import { MODLITBY } from '#lib/program/modlitby.ts';
import jks from '#lib/program/jks.json' with { type: 'json' };
import { DEFAULT_LOOK, type Background, type Look, type Pos, type ProgSong, type Stav } from '#lib/premietanie.ts';

// Premietanie keeps two files next to the database, which the sync rebuilds but never touches (as song-notes.json):
// data/song-slides.json  { "<song id>": { text, by, at } }: the slides of a song once someone fixed them by hand;
//                        a song without an entry is projected from a draft made of its source (lib/slides.ts)
// data/platna.json       the screens people took over, each with its program, its look and where it stands, so a
//                        screen comes back to the same slide after the server or the box by the projector restarts
// and data/pozadia/ with the one picture or video each screen was given as its background (<code>-<random>.<ext>)
const dir = path.dirname(dbFile);
const slidesFile = path.join(dir, 'song-slides.json');
const screensFile = path.join(dir, 'platna.json');
const backgrounds = path.join(dir, 'pozadia');
const now = () => new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Bratislava' });
const write = (file: string, data: unknown) => {
	const tmp = `${file}.${process.pid}.tmp`;
	fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n');
	fs.renameSync(tmp, file);
};

// ---- slides ----

type Saved = { text: string; by: string; at: string };
const readSlides = (): Record<string, Saved> => (fs.existsSync(slidesFile) ? JSON.parse(fs.readFileSync(slidesFile, 'utf8')) : {});

/** The slides someone saved for a song, null while it is projected from the draft. */
export const savedSlides = (songId: number): Saved | null => readSlides()[songId] ?? null;

/** A zápis as it is kept: line ends and spaces tidied, at most a song's worth of text. */
export function cleanSlides(text: string): string | null {
	const out = text.replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
	return out && out.length <= 30_000 ? out + '\n' : null;
}

/** Saves the slides of a song; null goes back to the draft. Every screen with the song in its program reloads it. */
export function saveSlides(songId: number, text: string | null, by: string) {
	const everything = readSlides();
	if (text) everything[songId] = { text, by, at: now() };
	else delete everything[songId];
	write(slidesFile, everything);
	songChanged(songId);
}

// ---- screens ----

type Screen = { code: string; name: string; owner: number | null; created: string; from: string | null; queue: number[]; pos: Pos;
	blank: boolean; look: Look; rev: number; prog: number };
type Role = 'platno' | 'ovladac';
type Sub = { role: Role; send: (s: Stav) => void };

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
if (fs.existsSync(screensFile)) for (const s of JSON.parse(fs.readFileSync(screensFile, 'utf8')) as Screen[]) screens.set(s.code, { ...s, look: { ...DEFAULT_LOOK, ...s.look } });

const persist = () => write(screensFile, [...screens.values()].filter((s) => s.owner !== null));
export const cleanCode = (raw: string) => {
	const code = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
	return CODE.test(code) ? code : null;
};

const stavOf = (s: Screen): Stav => ({ name: s.name, claimed: s.owner !== null, rev: s.rev, prog: s.prog, from: s.from, queue: s.queue, pos: s.pos,
	blank: s.blank, look: s.look, outputs: [...(subs.get(s.code) ?? [])].filter((x) => x.role === 'platno').length });

function tell(s: Screen) {
	const stav = stavOf(s);
	for (const sub of subs.get(s.code) ?? []) sub.send(stav);
}
/** A change of the screen: everyone watching hears it, and a screen someone owns is written down. */
function changed(s: Screen, program = false) {
	s.rev++;
	if (program) s.prog++;
	if (s.owner !== null) persist();
	tell(s);
}

/** A new screen that shows its code and waits for someone to take it over. */
export function newScreen(): string {
	const old = Date.now() - UNCLAIMED_FOR;
	for (const [code, since] of waitingSince) {
		if (since < old || waitingSince.size > MAX_UNCLAIMED) { waitingSince.delete(code); if (screens.get(code)?.owner === null) screens.delete(code); }
	}
	let code = '';
	do code = Array.from(crypto.randomBytes(6), (b) => ALPHABET[b % ALPHABET.length]).join(''); while (screens.has(code));
	screens.set(code, { code, name: '', owner: null, created: now(), from: null, queue: [], pos: { song: -1, step: -1 }, blank: false, look: { ...DEFAULT_LOOK }, rev: 0, prog: 0 });
	waitingSince.set(code, Date.now());
	return code;
}

export const screenStav = (code: string): Stav | null => {
	const s = screens.get(code);
	return s ? stavOf(s) : null;
};

/** The screens someone runs: their own, for an admin everyone's. */
export function screensOf(user: User) {
	return [...screens.values()].filter((s) => s.owner !== null && (user.admin || s.owner === user.id))
		.map((s) => ({ code: s.code, name: s.name, songs: s.queue.length, from: s.from, outputs: stavOf(s).outputs, mine: s.owner === user.id }))
		.sort((a, b) => a.name.localeCompare(b.name, 'sk'));
}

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

/** Whether this user may let the screen go: whoever took it over, or an admin. */
export const ownsScreen = (code: string, user: User) => {
	const s = screens.get(code);
	return !!s && (user.admin || s.owner === user.id);
};

/** Lets a screen go: it shows a new code again and its program is forgotten. */
export function removeScreen(code: string, user: User): boolean {
	const s = screens.get(code);
	if (!s || !ownsScreen(code, user)) return false;
	screens.delete(code);
	persist();
	dropBackgrounds(code);
	// the pages still open on it hear that it is gone
	for (const sub of subs.get(code) ?? []) sub.send({ ...stavOf(s), claimed: false, name: '', rev: s.rev + 1 });
	subs.delete(code);
	return true;
}

/** Watches a screen: `send` gets what it shows now and every change, until the returned function is called. */
export function subscribe(code: string, role: Role, send: (s: Stav) => void): (() => void) | null {
	const s = screens.get(code);
	if (!s) return null;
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
// hymn is its number with a minus and a prayer -(10000 + its number), so a queue stays a list of numbers.
const MODLITBA = 10_000;
const HYMNS = new Map((jks as { n: number; t: string }[]).map((j) => [-j.n, j.t]));
const PRAYERS = new Map(Object.values(MODLITBY).map((m) => [-(MODLITBA + m.cislo), m]));
function unsung(id: number): ProgSong | null {
	const hymn = HYMNS.get(id), prayer = PRAYERS.get(id);
	const of = { id, drafted: false, problems: [] };
	// the words of a hymn are in the book people hold, the screen says which one to open
	if (hymn) return { ...of, title: hymn, artist: `JKS ${-id}`, steps: [{ label: 'JKS', note: '', lines: [`JKS ${-id}`, ...breakLine(hymn)], part: 1, of: 1 }] };
	return prayer ? { ...of, title: prayer.t, artist: 'modlitba', steps: textSteps('Modlitba', prayer.text) } : null;
}

/** The songs of a screen's program with their slides, as the screen's owner sees them (their private songs too). */
export function programOf(code: string): { prog: number; songs: ProgSong[] } | null {
	const s = screens.get(code);
	if (!s) return null;
	return { prog: s.prog, songs: songsOf(s) };
}

function songsOf(s: Screen): ProgSong[] {
	if (!s.queue.length) return [];
	const owner = s.owner === null ? null : one<{ id: number; is_admin: number }>('SELECT id, is_admin FROM users WHERE id = ?', s.owner);
	const rows = new Map(all<{ id: number; title: string; artist: string | null; content: string; public: number; owner_id: number | null }>(
		`SELECT id, title, artist, content, public, owner_id FROM songs WHERE id IN (${s.queue.map(() => '?').join(',')})`, ...s.queue).map((r) => [r.id, r]));
	const saved = readSlides();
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

/** A song or its slides changed: the screens that have it in their program fetch it again. */
export function songChanged(songId: number) {
	for (const s of screens.values()) if (s.queue.includes(songId)) changed(s, true);
}

const BACKGROUNDS = new Set<Background>(['cierna', 'obrazok', 'video', 'kamera']);
const VIDEO = /\.(mp4|webm|mov|m4v|ogv)(\?.*)?$/i;

export type Op =
	| { op: 'set'; pos?: Pos; blank?: boolean }
	| { op: 'book'; id: number }
	| { op: 'queue'; ids: number[] }
	| { op: 'add'; id: number }
	| { op: 'look'; bg?: Background; url?: string; tma?: number; pismo?: number }
	| { op: 'name'; name: string };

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
	if (o.op === 'set') {
		const pos = o.pos as Partial<Pos> | undefined;
		if (pos) {
			const song = int(pos.song);
			const step = int(pos.step);
			if (song === null || step === null) return 'Neplatné miesto v programe.';
			if (!s.queue.length) s.pos = { song: -1, step: -1 };
			else {
				const at = Math.min(Math.max(song, 0), s.queue.length - 1);
				s.pos = { song: at, step: Math.min(Math.max(step, -1), songsOf({ ...s, queue: [s.queue[at]] })[0].steps.length) };
			}
		}
		if (typeof o.blank === 'boolean') s.blank = o.blank;
		changed(s);
		return stavOf(s);
	}
	if (!user) return 'Na toto sa treba prihlásiť.';
	const exists = (ids: number[]) => new Set([...ids.filter((id) => HYMNS.has(id) || PRAYERS.has(id)),
		...(ids.length ? all<{ id: number }>(`SELECT id FROM songs WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids).map((r) => r.id) : [])]);
	// the song on the screen stays the song on the screen when the program around it changes
	const requeue = (ids: number[], from: string | null) => {
		const current = s.queue[s.pos.song];
		// a prayer or a song can be in the program twice: the one that is on is the nearest
		const at = current === undefined ? -1 : ids.reduce((best, id, i) => (id === current && (best < 0 || Math.abs(i - s.pos.song) < Math.abs(best - s.pos.song)) ? i : best), -1);
		s.queue = ids.slice(0, MAX_QUEUE);
		s.from = from;
		s.pos = at >= 0 ? { song: at, step: s.pos.step } : { song: s.queue.length ? 0 : -1, step: -1 };
	};
	if (o.op === 'book') {
		const b = one<{ name: string; songs: string }>('SELECT name, songs FROM songbooks WHERE id = ? AND public = 1', int(o.id) ?? 0);
		if (!b) return 'Taký spevník nemáme.';
		const p = programy().get(int(o.id) ?? 0);
		// a programme goes as it was put together; of a songbook each song once, in its order, as its own page walks it
		const ids = p ? p.polozky.flatMap((x) => (x.druh === 'modlitba' && x.modlitba ? [-(MODLITBA + MODLITBY[x.modlitba]?.cislo)] : x.id ? [x.id] : []))
			: [...new Set(b.songs.split(/[,;\s]+/).map((x) => x.match(/^\d+-(\d+)$/)).filter((m) => !!m).map((m) => Number(m[1])))];
		const known = exists(ids);
		requeue(ids.filter((id) => known.has(id)), b.name);
		s.pos = { song: s.queue.length ? 0 : -1, step: -1 };
		s.blank = false;
		changed(s, true);
	} else if (o.op === 'queue') {
		const ids = Array.isArray(o.ids) ? o.ids.map(Number).filter((n) => Number.isInteger(n) && n !== 0) : null;
		if (!ids) return 'Program neprišiel celý, skús to znova.';
		const known = exists(ids);
		requeue(ids.filter((id) => known.has(id)), s.from);
		changed(s, true);
	} else if (o.op === 'add') {
		const id = int(o.id) ?? 0;
		if (!exists([id]).has(id)) return 'Takú pieseň nemáme.';
		// right after the song that is on now: that is where someone adds a song during the mass
		const ids = s.queue.slice();
		ids.splice(s.pos.song + 1, 0, id);
		requeue(ids, s.from);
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
	const l = all<{ id: number; name: string }>('SELECT id, name FROM songbooks WHERE public = 1 ORDER BY modified DESC'), p = programy();
	const dnes = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Bratislava' });
	const vzdialeny = (d: string) => Math.abs(Date.parse(d.slice(0, 10)) - Date.parse(dnes));
	return [
		// the nearest day on top: that is the one being prepared or sung
		...l.filter((b) => p.has(b.id)).map((b) => ({ ...b, d: p.get(b.id)!.den })).sort((a, b) => vzdialeny(a.d) - vzdialeny(b.d))
			.map(({ id, name, d }) => ({ id, name, kedy: datum(d.slice(0, 10)) })),
		...l.filter((b) => !p.has(b.id))
	];
}

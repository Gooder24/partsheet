// The catalogue at /zoznam: rows of data/zoznam.sqlite together with the songbook's songs, what people change in them
// and the XP they get for it. A row tied to a song has the song's own state (Hotové, Na kontrolu); any other has what
// a person or the source gave it. Someone who may not see a song sees its row as if it were not in the songbook.
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { all, dbFile } from './db.ts';
import { canEdit, type User } from './auth.ts';
import { naraz, otvorZoznam, sparuj, type Piesen } from './zoznamDb.ts';
import {
	CIEL_TYZDNA, FARBY_PREZYVOK, KTO, LEVEL_FARBY, klucNazvu, levelZ, menoStavu, POCUVANI_DENNE, POCUVAT_SEKUND, spotifyId, STAVY, VYSKYT, XP, xpLevelu, ytId, zjednodus,
	type Kto, type Stav, type Vyskyt, type XpTyp, type Zisk
} from '#lib/zoznam.ts';

let spojenie: DatabaseSync | null = null;
/** The catalogue's database, opened on first use. The songbook may have been written anew since the last start
 *  (partsheet-sync), so its songs are tied again then. */
function zdb(): DatabaseSync {
	if (spojenie) return spojenie;
	const db = otvorZoznam(path.join(path.dirname(dbFile), 'zoznam.sqlite'));
	naraz(db, () => sparuj(db, piesne()));
	return (spojenie = db);
}
const zall = <T>(sql: string, ...a: (string | number | null)[]) => zdb().prepare(sql).all(...a) as T[];
const zone = <T>(sql: string, ...a: (string | number | null)[]) => zdb().prepare(sql).get(...a) as T | undefined;
const zrun = (sql: string, ...a: (string | number | null)[]) => Number(zdb().prepare(sql).run(...a).changes);

const piesne = () => all<Piesen>('SELECT id, title, artist, youtube FROM songs ORDER BY public DESC, id');
const teraz = () => new Date().toISOString();

// ---- rows ----

type Db = {
	key: string; pozicia: number | null; title: string; artist: string; trvanie_ms: number | null; spotify_id: string | null; in_spotify: number; yt_id: string | null;
	zaklad: Stav; poznamka: string | null; len_clen: number; song_id: number | null; stav: Stav | null; clen: string | null; sporny_od: string | null; song_rucne: number | null;
	yt_rucne: number; sp_rucne: number;
};
type Song = { id: number; title: string; artist: string | null; youtube: string | null; public: number; needs_review: number; owner_id: number | null; dark: number };

const RIADKY = `SELECT p.key, p.pozicia, p.title, p.artist, p.trvanie_ms, COALESCE(r.spotify_id, p.spotify_id) AS spotify_id, p.in_spotify,
	COALESCE(r.yt_id, p.yt_id) AS yt_id, p.zaklad, COALESCE(r.poznamka, p.poznamka) AS poznamka, p.len_clen,
	CASE WHEN r.song_id = 0 THEN NULL ELSE COALESCE(r.song_id, p.song_id) END AS song_id, r.song_id AS song_rucne,
	r.yt_id IS NOT NULL AS yt_rucne, r.spotify_id IS NOT NULL AS sp_rucne, r.stav, r.clen, r.sporny_od
	FROM polozky p LEFT JOIN rucne r ON r.key = p.key WHERE p.aktivna = 1`;

export type Riadok = {
	key: string; pozicia: number | null; title: string; artist: string; trvanie: number | null;
	spotify: boolean; spotifyId: string | null; yt: string | null; stav: Stav; poznamka: string | null; clen: string | null;
	/** the song in the songbook, when this person may see it */
	piesen: { id: number; upravi: boolean; video: boolean } | null;
};

// `dark` is only in Dvorište's songbook: such a song is for someone signed in
let maDark: boolean | null = null;
function songy(): Map<number, Song> {
	maDark ??= all<{ name: string }>('PRAGMA table_info(songs)').some((c) => c.name === 'dark');
	return new Map(all<Song>(`SELECT id, title, artist, youtube, public, needs_review, owner_id, ${maDark ? 'dark' : '0 AS dark'} FROM songs`).map((s) => [s.id, s]));
}
const vidi = (user: User | null, s: Song) => user?.admin || (!!user && s.owner_id === user.id) || (!!s.public && (!!user || !s.dark));

/** The state a row shows: a song in the songbook has its own, unless someone marked it disputed or is working on it. */
export function stavRiadku(rucny: Stav | null, zaklad: Stav, song: { needs_review: number } | null): Stav {
	if (!song) return rucny ?? zaklad;
	if (rucny === 'edge') return 'edge';
	return song.needs_review ? (rucny === 'work' ? 'work' : 'review') : 'done';
}

function naRiadok(r: Db, songs: Map<number, Song>, user: User | null): Riadok | null {
	const s = r.song_id ? songs.get(r.song_id) : undefined;
	if (!user && (r.len_clen || s?.dark)) return null;
	const viditelna = s && vidi(user, s) ? s : null;
	return {
		key: r.key, pozicia: r.pozicia, title: r.title, artist: r.artist, trvanie: r.trvanie_ms, spotify: !!r.in_spotify || !!r.spotify_id, spotifyId: r.spotify_id, yt: r.yt_id,
		stav: stavRiadku(r.stav, r.zaklad, viditelna), poznamka: r.poznamka || null, clen: user ? r.clen : null,
		piesen: viditelna && { id: viditelna.id, upravi: canEdit(user, viditelna.owner_id), video: !!ytId(viditelna.youtube) }
	};
}

function riadky(user: User | null): Riadok[] {
	const songs = songy();
	return zall<Db>(`${RIADKY} ORDER BY p.poradie`).flatMap((r) => naRiadok(r, songs, user) ?? []);
}

// ---- the list ----

/** strana: null without one in the address, then the page with the open song, else the first. */
export type Filter = { q: string; vyskyt: Vyskyt; stav: Stav | null; kto: Kto; strana: number | null; p: string | null };
export const NA_STRANE = 50;

export function filterZ(p: URLSearchParams, user: User | null): Filter {
	const vyber = <T extends string>(z: readonly { id: T }[], v: string | null, inak: T) => z.find((x) => x.id === v)?.id ?? inak;
	return {
		q: (p.get('q') ?? '').trim().slice(0, 200), vyskyt: vyber(VYSKYT, p.get('playlist'), 'vsetky'), stav: STAVY.find((s) => s.id === p.get('stav'))?.id ?? null,
		kto: user ? vyber(KTO, p.get('kto'), 'vsetky') : 'vsetky', p: p.get('p'),
		strana: Number(p.get('strana')) ? Math.max(1, Math.trunc(Number(p.get('strana')))) : null
	};
}

// folding 2 370 titles is most of the work of a search; a title is folded once
const zlozene = new Map<string, string>();
function zloz(s: string) {
	let z = zlozene.get(s);
	if (z === undefined) {
		if (zlozene.size > 20_000) zlozene.clear();
		zlozene.set(s, (z = ` ${zjednodus(s)}`));
	}
	return z;
}

/** Whether a row answers a search: #49 is a position, else every word begins a word of the title, artist or note. */
export function sediHladanie(q: string, r: Pick<Riadok, 'pozicia' | 'title' | 'artist' | 'poznamka'>): boolean {
	const cislo = /^#\s*(\d+)$/.exec(q.trim());
	if (cislo) return r.pozicia === Number(cislo[1]);
	const slova = zjednodus(q).split(' ').filter(Boolean);
	const text = zloz(`${r.title} ${r.artist} ${r.poznamka ?? ''}`);
	return slova.every((s) => text.includes(` ${s}`));
}

const sediVyskyt = (v: Vyskyt, r: Riadok) =>
	v === 'oba' ? r.spotify && !!r.yt : v === 'sp' ? r.spotify && !r.yt : v === 'yt' ? !r.spotify && !!r.yt : v === 'v' ? !!r.piesen : v === 'mimo' ? !r.piesen : true;

export function zoznam(user: User | null, f: Filter) {
	const vsetky = riadky(user);
	const zuzene = vsetky.filter((r) => sediVyskyt(f.vyskyt, r) && (f.kto === 'vsetky' || (f.kto === 'moje' ? r.clen === user?.username : !r.clen && r.stav !== 'done')) && (!f.q || sediHladanie(f.q, r)));
	const pocty = Object.fromEntries(STAVY.map((s) => [s.id, 0])) as Record<Stav, number>;
	for (const r of zuzene) pocty[r.stav]++;
	const najdene = f.stav ? zuzene.filter((r) => r.stav === f.stav) : zuzene;
	const stran = Math.max(1, Math.ceil(najdene.length / NA_STRANE));
	const strana = Math.min(f.strana ?? Math.floor(Math.max(0, najdene.findIndex((r) => r.key === f.p)) / NA_STRANE) + 1, stran);
	return {
		riadky: najdene.slice((strana - 1) * NA_STRANE, strana * NA_STRANE), najdenych: najdene.length, vStave: zuzene.length, strana, stran, pocty,
		celkom: { spolu: vsetky.length, vSpevniku: vsetky.filter((r) => r.piesen).length, hotove: vsetky.filter((r) => r.stav === 'done').length }
	};
}

// ---- one song ----

export type Posluch = { username: string; verdikt: 'sedi' | 'ina' | 'sporny'; platny: boolean };

const jeden = (key: string) => zone<Db>(`${RIADKY} AND p.key = ?`, key);
const zdrojNahravky = (r: { yt_id: string | null; spotify_id: string | null }) => r.yt_id ?? r.spotify_id;

/** Everything the detail shows about one row, or null when there is no such row for this person. */
export function detail(user: User | null, key: string) {
	const r = jeden(key);
	const riadok = r && naRiadok(r, songy(), user);
	if (!r || !riadok) return null;
	const zdroj = zdrojNahravky(r);
	const pocuvania = user ? zall<{ username: string; verdikt: Posluch['verdikt'] | null; zdroj: string; zacate: number }>('SELECT username, verdikt, zdroj, zacate FROM pocuvania WHERE key = ? ORDER BY kedy', key) : [];
	const moje = pocuvania.find((p) => p.username === user?.username && p.zdroj === zdroj);
	return {
		...riadok,
		// songs of the same name the matching was not sure about, for „Je to táto“
		menovci: user && !riadok.piesen ? menovci(user, r) : [],
		nesedi: !!zdroj && !!zone('SELECT 1 FROM pocuvania WHERE key = ? AND zdroj = ? AND verdikt = \'ina\'', key, zdroj),
		spornyOd: user ? r.sporny_od : null,
		pocuvania: pocuvania.flatMap((p) => (p.verdikt ? [{ username: p.username, verdikt: p.verdikt, platny: p.zdroj === zdroj }] : [])),
		mojVerdikt: moje?.verdikt ?? null,
		/** for how many seconds this person has been listening, null when they are not */
		pocuvam: moje && !moje.verdikt ? Math.floor((Date.now() - moje.zacate) / 1000) : null,
		stavy: dovoleneStavy(riadok),
		xpZaPocuvanie: !!user && !maXp(user.username, 'pocuvanie', key) && dnesPocuvani(user.username) < POCUVANI_DENNE
	};
}
function menovci(user: User, r: Db) {
	const k = klucNazvu(r.title);
	return [...songy().values()].filter((s) => vidi(user, s) && klucNazvu(s.title) === k).slice(0, 4).map((s) => ({ id: s.id, title: s.title, artist: s.artist }));
}
export type Detail = NonNullable<ReturnType<typeof detail>>;

/** A row by its key for the pages that add it to the songbook; `skryta`: the songbook has it as someone's private song. */
export function naPridanie(user: User, key: string | null) {
	const r = key ? jeden(key) : undefined;
	if (!r) return null;
	const s = r.song_id ? songy().get(r.song_id) : undefined;
	return { key: r.key, title: r.title, artist: r.artist, yt: r.yt_id, piesen: s && vidi(user, s) ? s.id : null, skryta: !!s && !vidi(user, s) };
}

// ---- people ----

export type Clen = { username: string; meno: string; farba: string | null };

const zakladneXp = () => all<{ username: string; name: string; xp: number; nick_color: string | null }>(
	`SELECT u.username, u.name, COALESCE(x.add_song + x.edit_song + x.special, 0) AS xp, s.nick_color
	 FROM users u LEFT JOIN user_xp x ON x.user_id = u.id LEFT JOIN user_settings s ON s.user_id = u.id`);

function ludia() {
	const events = new Map(zall<{ username: string; xp: number }>('SELECT username, sum(body) AS xp FROM xp_events GROUP BY username').map((e) => [e.username, e.xp]));
	return new Map(zakladneXp().map((u) => {
		const xp = u.xp + (events.get(u.username) ?? 0);
		// a colour of its own from level 20 (docs/DESIGN.md)
		const farba = levelZ(xp) >= LEVEL_FARBY && u.nick_color ? (FARBY_PREZYVOK[u.nick_color] ?? (/^#[0-9a-f]{6}$/i.test(u.nick_color) ? u.nick_color : null)) : null;
		return [u.username, { username: u.username, meno: u.name || u.username, xp, farba }] as const;
	}));
}

/** Monday 00:00 of this week in Bratislava, as the ISO time xp_events keeps. */
export function zaciatokTyzdna(d = new Date()): string {
	const posun = (t: Date) => new Date(t.toLocaleString('sv-SE', { timeZone: 'Europe/Bratislava' }).replace(' ', 'T') + 'Z').getTime() - Math.floor(t.getTime() / 1000) * 1000;
	const miestny = new Date(d.getTime() + posun(d));
	miestny.setUTCHours(0, 0, 0, 0);
	miestny.setUTCDate(miestny.getUTCDate() - ((miestny.getUTCDay() + 6) % 7));
	return new Date(miestny.getTime() - posun(miestny)).toISOString();
}

/** The band above the list: the week's goal, and for someone signed in their level, the week's five and who can be given a song. */
export function pas(user: User | null) {
	const od = zaciatokTyzdna();
	const tyzden = { krokov: zone<{ n: number }>('SELECT count(*) AS n FROM xp_events WHERE kedy >= ?', od)!.n, ciel: CIEL_TYZDNA };
	if (!user) return { tyzden, ja: null, rebricek: [], clenovia: [] as Clen[] };
	const l = ludia();
	const ja = l.get(user.username);
	const xp = ja?.xp ?? 0;
	const level = levelZ(xp);
	const rebricek = zall<{ username: string; xp: number }>('SELECT username, sum(body) AS xp FROM xp_events WHERE kedy >= ? GROUP BY username ORDER BY xp DESC, min(kedy)', od)
		.flatMap((r) => { const c = l.get(r.username); return c ? [{ username: c.username, meno: c.meno, farba: c.farba, xp: r.xp }] : []; }).slice(0, 5);
	return {
		tyzden, rebricek,
		ja: { username: user.username, xp, level, od: xpLevelu(level), po: xpLevelu(level + 1), dnesPocuvani: dnesPocuvani(user.username) },
		clenovia: [...l.values()].map(({ username, meno, farba }) => ({ username, meno, farba })).sort((a, b) => a.meno.localeCompare(b.meno, 'sk'))
	};
}

// ---- XP ----

// what a person has just earned, for the message on their next page (hooks.server.ts, lib/zisk.svelte.ts)
const cerstve = new Map<string, Zisk[]>();
export function vyberZisky(username: string): Zisk[] {
	const z = cerstve.get(username) ?? [];
	cerstve.delete(username);
	return z;
}

const maXp = (username: string, typ: XpTyp, ciel: string) => !!zone('SELECT 1 FROM xp_events WHERE username = ? AND typ = ? AND ciel = ?', username, typ, ciel);
/** Gives XP once for a person, action and target; `prvy`: only to the first person ever. */
function odmen(user: User, typ: XpTyp, ciel: string, prvy = false): boolean {
	if (prvy && zone('SELECT 1 FROM xp_events WHERE typ = ? AND ciel = ?', typ, ciel)) return false;
	const { body, popis } = XP[typ];
	if (!zrun('INSERT OR IGNORE INTO xp_events (username, typ, ciel, body, kedy) VALUES (?, ?, ?, ?, ?)', user.username, typ, ciel, body, teraz())) return false;
	cerstve.set(user.username, [...(cerstve.get(user.username) ?? []), { body, popis }]);
	return true;
}
function dnesPocuvani(username: string) {
	const den = (d: Date) => d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Bratislava' });
	const od = new Date(Date.now() - 26 * 3600_000).toISOString();
	return zall<{ kedy: string }>("SELECT kedy FROM xp_events WHERE username = ? AND typ = 'pocuvanie' AND kedy > ?", username, od).filter((e) => den(new Date(e.kedy)) === den(new Date())).length;
}

const klucePiesne = (id: number) => zall<{ key: string }>(`SELECT p.key FROM polozky p LEFT JOIN rucne r ON r.key = p.key
	WHERE p.aktivna = 1 AND (r.song_id = ? OR (r.song_id IS NULL AND p.song_id = ?)) ORDER BY p.poradie`, id, id).map((r) => r.key);

/** The work on a row is over once its song is in the songbook: the plan and „Rozpracované“ go, who did it stays. */
const zrusPlan = (keys: string[]) => { for (const k of keys) zrun("UPDATE rucne SET stav = NULL WHERE key = ? AND stav IN ('plan', 'work', 'none')", k); };

function odmenZaradenie(user: User, id: number) {
	const keys = klucePiesne(id);
	// one song is one step, also when the playlist has it three times or another row was tied to it by hand
	if (!keys.length || keys.some((k) => zone("SELECT 1 FROM xp_events WHERE typ = 'zaradenie' AND ciel = ?", k))) return;
	odmen(user, 'zaradenie', keys[0]!, true);
}

/** After a song was saved (edit.ts): ties a new one to its row, and gives XP for the new song or for one checked with
 *  its recording. The song is saved already, so whatever goes wrong here only goes to the log. */
export function piesenUlozena(user: User, id: number, co: { nova?: boolean; overena?: boolean }) {
	try {
		naraz(zdb(), () => {
			if (co.nova) {
				sparuj(zdb(), piesne());
				zrusPlan(klucePiesne(id));
				odmenZaradenie(user, id);
			}
			if (co.overena) {
				zrusPlan(klucePiesne(id));
				const s = songy().get(id);
				if (ytId(s?.youtube) || klucePiesne(id).some((k) => { const r = jeden(k); return r && zdrojNahravky(r); })) odmen(user, 'overenie', `piesen:${id}`);
			}
		});
	} catch (e) {
		console.error(`zoznam: pieseň ${id} je uložená, ale zoznam o nej nevie`, e);
	}
}

/** Ties a row to the song that was added from it. XP only for a song that is new (`nova`), not for one found there. */
export function zaradPiesen(user: User, key: string, id: number, nova: boolean) {
	const r = jeden(key);
	const s = songy().get(id);
	if (!r || !s || !vidi(user, s)) return;
	naraz(zdb(), () => {
		if (r.song_id !== id) uprav(user, key, { song_id: id });
		zrusPlan([key]);
		if (nova) odmenZaradenie(user, id);
	});
}

// ---- changes ----

type Rucne = { stav?: Stav | null; clen?: string | null; poznamka?: string | null; yt_id?: string | null; spotify_id?: string | null; song_id?: number | null; sporny_od?: string | null };
function uprav(user: User, key: string, co: Rucne) {
	const polia = Object.keys(co) as (keyof Rucne)[];
	zrun('INSERT OR IGNORE INTO rucne (key) VALUES (?)', key);
	zrun(`UPDATE rucne SET ${polia.map((p) => `${p} = ?`).join(', ')}, kto = ?, kedy = ? WHERE key = ?`, ...polia.map((p) => co[p] ?? null), user.username, teraz(), key);
}

/** Why a change was not made, in words for the person; null when it was. */
export type Chyba = string | null;
const NIET = 'Takú pieseň v zozname nemáme.';

/** Which states a person may give a row, each with the reason when not. */
export function dovoleneStavy(r: Pick<Riadok, 'piesen' | 'stav'>): Record<Stav, string | null> {
	const mimo = 'Najprv pridaj pieseň do spevníka.';
	const vnutri = 'Pieseň už v spevníku je.';
	const cudzia = 'Zmení to správca alebo ten, kto pieseň pridal.';
	const kontrola = !r.piesen ? mimo : r.piesen.upravi ? null : cudzia;
	return { done: kontrola, review: kontrola, plan: r.piesen ? vnutri : null, work: r.piesen && r.stav === 'done' ? 'Pieseň je už hotová, najprv ju vráť na kontrolu.' : null, edge: null, none: r.piesen ? vnutri : null };
}

/** Changes a row's state. `oznac` marks the song itself checked or not (edit.ts), for Hotové and Na kontrolu. */
export function zmenStav(user: User, key: string, stav: Stav, oznac: (user: User, id: number, hotova: boolean) => void): Chyba {
	const r = jeden(key);
	const riadok = r && naRiadok(r, songy(), user);
	if (!r || !riadok) return NIET;
	if (riadok.stav === stav) return null;
	const { piesen } = riadok;
	const songStav = piesen && (songy().get(piesen.id)!.needs_review ? 'review' : 'done');
	const zakaz = dovoleneStavy(riadok)[stav];
	// back to the state the song has anyway changes nothing in the songbook, so anyone may
	if (zakaz && stav !== songStav) return `${menoStavu(stav)} sa nedá nastaviť. ${zakaz}`;
	if (stav === 'work' && songStav === 'done') return 'Rozpracované sa nedá nastaviť. Pieseň je už hotová, najprv ju vráť na kontrolu.';
	const vyriesil = riadok.stav === 'edge' && r.sporny_od !== user.username;
	naraz(zdb(), () => {
		if (stav === 'edge') uprav(user, key, { stav, sporny_od: user.username });
		else if (stav === 'done' || stav === 'review') uprav(user, key, { stav: null, sporny_od: null });
		else uprav(user, key, { stav, sporny_od: null, ...(stav === 'work' && !r.clen ? { clen: user.username } : stav === 'none' ? { clen: null } : {}) });
		if (vyriesil) odmen(user, 'sporny', key, true);
	});
	if ((stav === 'done' || stav === 'review') && stav !== songStav) oznac(user, piesen!.id, stav === 'done');
	return null;
}

/** Gives a row to a person, or to nobody (''). Someone who has a song is working on it. */
export function priradClena(user: User, key: string, username: string): Chyba {
	const r = jeden(key);
	const riadok = r && naRiadok(r, songy(), user);
	if (!r || !riadok) return NIET;
	if (username && !all('SELECT 1 FROM users WHERE username = ?', username).length) return 'Takého člena nemáme.';
	if (username && riadok.stav === 'done') return 'Pieseň je už hotová, netreba ju nikomu dávať.';
	const volny = !riadok.piesen && (riadok.stav === 'plan' || riadok.stav === 'none');
	uprav(user, key, { clen: username || null, ...(username && volny ? { stav: 'work' as const } : !username && r.stav === 'work' ? { stav: riadok.piesen ? null : ('plan' as const) } : {}) });
	return null;
}

export function zmenPoznamku(user: User, key: string, text: string): Chyba {
	const r = jeden(key);
	if (!r || !naRiadok(r, songy(), user)) return NIET;
	const t = text.trim().replace(/\s+/g, ' ');
	if (t.length > 300) return 'Poznámka môže mať najviac 300 znakov.';
	uprav(user, key, { poznamka: t });
	return null;
}

/** Adds a missing YouTube or Spotify link, or a better one for a recording that is another version. */
export function doplnOdkaz(user: User, key: string, odkaz: string): Chyba {
	const r = jeden(key);
	if (!r || !naRiadok(r, songy(), user)) return NIET;
	const yt = ytId(odkaz);
	const sp = yt ? null : spotifyId(odkaz);
	if (!yt && !sp) return 'Vlož odkaz na video z YouTube alebo na skladbu na Spotify.';
	const pole = yt ? 'yt_id' : 'spotify_id';
	const nove = (yt ?? sp)!;
	if (r[pole] === nove) return 'Tento odkaz tu už je.';
	const ina = zone<{ title: string; pozicia: number | null }>(`SELECT p.title, p.pozicia FROM polozky p LEFT JOIN rucne r ON r.key = p.key
		WHERE p.aktivna = 1 AND p.key != ? AND COALESCE(r.${pole}, p.${pole}) = ?`, key, nove);
	if (ina) return `Tento odkaz už má ${ina.title}${ina.pozicia ? ` (#${ina.pozicia})` : ''}.`;
	const chybal = !r[pole];
	const nesedel = !chybal && !!zone("SELECT 1 FROM pocuvania WHERE key = ? AND zdroj = ? AND verdikt = 'ina' AND username != ?", key, r[pole], user.username);
	naraz(zdb(), () => {
		uprav(user, key, { [pole]: nove });
		if (chybal || nesedel) odmen(user, 'odkaz', `${key}#${yt ? 'yt' : 'sp'}`, true);
		if (!r.song_id && yt) sparuj(zdb(), piesne());
	});
	return null;
}

/** Ties a row to the song of the songbook that is the same one, or with 0 unties a wrong one. No XP: nothing was added. */
export function spoj(user: User, key: string, id: number): Chyba {
	const r = jeden(key);
	if (!r || !naRiadok(r, songy(), user)) return NIET;
	const s = id ? songy().get(id) : null;
	if (id && (!s || !vidi(user, s))) return 'Takú pieseň v spevníku nemáme.';
	naraz(zdb(), () => {
		uprav(user, key, { song_id: id });
		if (id) zrusPlan([key]);
	});
	return null;
}

/** Starts listening to a row's recording; the verdict counts POCUVAT_SEKUND later. */
export function zacniPocuvat(user: User, key: string): Chyba {
	const r = jeden(key);
	if (!r || !naRiadok(r, songy(), user)) return NIET;
	const zdroj = zdrojNahravky(r);
	if (!zdroj) return 'Pieseň nemá odkaz na nahrávku. Doplň ho a potom ju vypočuj.';
	// opening it again does not start the wait anew
	zrun(`INSERT INTO pocuvania (key, username, zdroj, zacate) VALUES (?, ?, ?, ?)
		ON CONFLICT(key, username) DO UPDATE SET zdroj = excluded.zdroj, zacate = excluded.zacate, verdikt = NULL, kedy = NULL
		WHERE zdroj != excluded.zdroj OR verdikt IS NOT NULL`, key, user.username, zdroj, Date.now());
	return null;
}

export function dajVerdikt(user: User, key: string, verdikt: string, teraz_ = Date.now()): Chyba {
	const r = jeden(key);
	if (!r || !naRiadok(r, songy(), user)) return NIET;
	if (verdikt !== 'sedi' && verdikt !== 'ina' && verdikt !== 'sporny') return 'Vyber, či nahrávka sedí.';
	const p = zone<{ zacate: number; verdikt: string | null }>('SELECT zacate, verdikt FROM pocuvania WHERE key = ? AND username = ? AND zdroj = ?', key, user.username, zdrojNahravky(r));
	if (!p || p.verdikt) return 'Najprv si nahrávku pusti.';
	const cakat = Math.ceil(POCUVAT_SEKUND - (teraz_ - p.zacate) / 1000);
	if (cakat > 0) return `Počúvaj ešte ${cakat} s, potom daj verdikt.`;
	naraz(zdb(), () => {
		zrun('UPDATE pocuvania SET verdikt = ?, kedy = ? WHERE key = ? AND username = ?', verdikt, teraz(), key, user.username);
		if (verdikt === 'sporny') uprav(user, key, { stav: 'edge', sporny_od: user.username });
		if (dnesPocuvani(user.username) < POCUVANI_DENNE) odmen(user, 'pocuvanie', key);
	});
	return null;
}

// ---- what to do next ----

/** The first song waiting for a check that this person may finish with its video. */
export function dalsiaNaOverenie(user: User): number | null {
	const songs = songy();
	const caka = riadky(user).find((r) => r.stav === 'review' && r.piesen?.upravi && r.piesen.video && songs.get(r.piesen.id)!.public && (!r.clen || r.clen === user.username) && !maXp(user.username, 'overenie', `piesen:${r.piesen.id}`));
	return caka?.piesen?.id ?? null;
}

/** A random row nobody has listened to yet, with a video that plays right in the page. */
export function nahodnaNaPocuvanie(user: User, nahoda = Math.random()): string | null {
	const pocute = new Set(zall<{ key: string }>('SELECT key FROM pocuvania WHERE verdikt IS NOT NULL').map((p) => p.key));
	const mozne = riadky(user).filter((r) => r.yt && r.stav !== 'done' && !pocute.has(r.key));
	return mozne[Math.min(mozne.length - 1, Math.floor(nahoda * mozne.length))]?.key ?? null;
}

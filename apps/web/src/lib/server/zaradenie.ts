import crypto from 'node:crypto';
import { detectUseInternationalNotation, lyricsOf } from '@partsheet/engine';
import { all } from './db.ts';
import { now, subor } from './subor.ts';
import type { User } from './auth.ts';
import type { Viewer } from './songs.ts';
import { tempos } from './songNotes.ts';
import { keyOf } from '#lib/key.ts';
import { bez } from '#lib/program/den.ts';
import { maAleluja, odhad, zhodaSMisalom } from '#lib/program/odhad.ts';
import { CASTI, jeKluc, OBDOBIA, ORD, ROLY, TEMY, type Ord, type Piesen, type Zaradenie } from '#lib/program/typy.ts';
import { SITE } from '#lib/web.ts';
import zakladRaw from './zaradenie.json?raw';

// Where each song fits ("Hodí sa na" on its page). What a person saved is in data/zaradenie.json next to the database,
// { "<song id>": Zaradenie & { kto, kedy } }, which the sync never touches; under it lies zaradenie.json beside this
// file, the songs sorted once by a computer from their words; any other song is guessed from its words (lib/program/odhad.ts).
const { look, read, write } = subor<Record<string, Zaradenie & { kto: string; kedy: string }>>('zaradenie.json', {});
type Zaklad = Zaradenie & { potvrdene: boolean; dvojniky?: number[] };
let zakladCache: Record<string, Zaklad> | null = null;
const getZaklad = () => (zakladCache ??= JSON.parse(zakladRaw) as Record<string, Zaklad>);

/** Saves where a song fits; null gives it back to the computer. */
export function saveZaradenie(user: User, songId: number, z: Zaradenie | null) {
	const all = read();
	if (z) all[songId] = { ...z, kto: user.username, kedy: now() };
	else delete all[songId];
	write(all);
}

/** Saves the sorting that came with the song's editor (ZaradeniePolia.svelte), only when a person touched it: what the
 *  computer said stays the computer's. */
export function ulozSPiesnou(user: User, songId: number, form: FormData) {
	if (SITE.duchovne && form.get('zaradenie') === 'zmenene') saveZaradenie(user, songId, cleanZaradenie(form));
}

/** The form of "Hodí sa na" as a Zaradenie; the order of casti, chvaly and temy is the order they were picked in. */
export function cleanZaradenie(form: FormData): Zaradenie {
	const zoznam = <T extends object>(name: string, co: T, max: number) => [...new Set(String(form.get(name) ?? '').split(','))].filter((x) => jeKluc(co, x)).slice(0, max) as (keyof T & string)[];
	const raw = form.get('ord'), ord = jeKluc(ORD, raw) ? raw : null, zivost = Math.trunc(Number(form.get('zivost')));
	// a liturgical song is that part of the Mass and nothing else
	return {
		ord, casti: ord ? [] : zoznam('casti', CASTI, 5), obdobia: zoznam('obdobia', OBDOBIA, 6), temy: ord ? [] : zoznam('temy', TEMY, 5), chvaly: ord ? [] : zoznam('chvaly', ROLY, 5),
		zivost: zivost >= 1 && zivost <= 5 ? zivost : 3, adoracia: !ord && form.get('adoracia') === 'on',
		poznamka: String(form.get('poznamka') ?? '').replace(/\s+/g, ' ').trim().slice(0, 200)
	};
}

/** A song's first chord in Slovak notation (H, B), whatever the song writes. */
export function slovenskaTonina(content: string): string | null {
	const k = keyOf(content);
	if (!k || !detectUseInternationalNotation(content)) return k;
	return k.startsWith('Bb') ? `B${k.slice(2)}` : k.startsWith('B') ? `H${k.slice(1)}` : k;
}

// the first line long enough to say something, without the stanza's number and repeat signs
const zaciatok = (lyrics: string) => lyrics.split('\n').map((l) => l.replace(/^\s*(®|R|\d+)\s*[.:)]\s*/, '').replace(/\/?:|:\/?/g, '').trim()).find((l) => l.length > 12)?.slice(0, 64) ?? '';

type Riadok = { id: number; title: string; artist: string | null; content: string; modified: string; needs_review: number; public: number; nsfw: number; owner_id: number | null };
const RIADOK = 'id, title, artist, content, modified, needs_review, public, nsfw, owner_id';
/** The tags of the old site, only a hint for the guess: nobody sees them here. */
function znackyZDb(ids?: number[]) {
	const tags = new Map<number, string[]>();
	for (const t of all<{ song_id: number; name: string }>('SELECT st.song_id, t.name FROM song_tags st JOIN tags t ON t.id = st.tag_id' + (ids ? ` WHERE st.song_id IN (${ids.map(Math.trunc).join(',')})` : ''))) tags.set(t.song_id, [...(tags.get(t.song_id) ?? []), t.name]);
	return tags;
}
// what is read from the words (key, missal, guess) is kept until the song changes; the process holds a few hundred songs
type Vypocet = Pick<Piesen, 'key' | 'zaciatok' | 'aleluja'> & { odtlacok: string; contentHash: string; odhad: Zaradenie; zhoda: Partial<Record<Ord, number>> };
const vypocty = new Map<number, Vypocet>();

function vypocet(r: Riadok, tags: string[], tempo: number | null): Vypocet {
	const odtlacok = `${r.modified}|${r.title}|${tags.join(',')}|${tempo}`, contentHash = crypto.createHash('sha1').update(r.content).digest('base64'), mam = vypocty.get(r.id);
	if (mam?.odtlacok === odtlacok && mam.contentHash === contentHash) return mam;
	const lyrics = lyricsOf(r.content);
	const x: Vypocet = { odtlacok, contentHash, key: slovenskaTonina(r.content), zaciatok: zaciatok(lyrics), aleluja: maAleluja(`${r.title} ${lyrics}`), odhad: odhad({ ...r, lyrics, tags, tempo }), zhoda: {} };
	vypocty.set(r.id, x);
	return x;
}

/** Where these songs fit, without anything else about them: for the marks and the filters of the library. */
export function zaradenia(ids: number[]): Map<number, Zaradenie> {
	const ulozene = look(), zaklad = getZaklad(), out = new Map<number, Zaradenie>(), nove: number[] = [];
	for (const id of ids) {
		const z = ulozene[id] ?? zaklad[id];
		if (z) out.set(id, z);
		else nove.push(id);
	}
	if (nove.length) {
		const tags = znackyZDb(nove), bpm = tempos();
		for (const r of all<Riadok>(`SELECT ${RIADOK} FROM songs WHERE id IN (${nove.map(Math.trunc).join(',')})`)) out.set(r.id, vypocet(r, tags.get(r.id) ?? [], bpm.get(r.id) ?? null).odhad);
	}
	return out;
}

/** Every song a programme may hold, with where it fits: the public ones, and the viewer's own private ones marked as
 *  such. `ids` narrows it. */
export function piesne(viewer: Viewer, ids?: number[]): Piesen[] {
	if (ids && !ids.length) return [];
	const rows = all<Riadok>(`SELECT ${RIADOK} FROM songs
		WHERE (public = 1 OR owner_id = ?) AND nsfw = 0 ${ids ? `AND id IN (${ids.map(Math.trunc).join(',')})` : ''} ORDER BY id`, viewer?.id ?? null);
	const tags = znackyZDb(ids), bpm = tempos(), ulozene = look();
	// the same song entered twice: the listed ones, and any two with one title and one first line
	const rovnake = new Map<string, number[]>();
	const vs = rows.map((r) => vypocet(r, tags.get(r.id) ?? [], bpm.get(r.id) ?? null)), kluce = rows.map((r, i) => `${bez(r.title)}|${bez(vs[i].zaciatok)}`);
	rows.forEach((r, i) => rovnake.set(kluce[i], [...(rovnake.get(kluce[i]) ?? []), r.id]));
	const ZAKLAD = getZaklad();
	return rows.map((r, i) => {
		const v = vs[i], z = ZAKLAD[r.id], clovek = ulozene[r.id];
		const { ord, casti, obdobia, temy, chvaly, zivost, adoracia, poznamka }: Zaradenie = clovek ?? z ?? v.odhad;
		const zhoda = ord ? (v.zhoda[ord] ??= zhodaSMisalom(ord, lyricsOf(r.content))) : undefined;
		return {
			id: r.id, title: r.title.trim(), artist: (r.artist ?? '').trim(), key: v.key, ord, casti, obdobia, temy, chvaly, zivost, adoracia, poznamka,
			potvrdene: !!clovek || !!z?.potvrdene, naKontrolu: !!r.needs_review, zaciatok: v.zaciatok, aleluja: v.aleluja,
			...(zhoda === undefined ? {} : { zhoda }), dvojniky: [...new Set([...(z?.dvojniky ?? []), ...(rovnake.get(kluce[i]) ?? [])])].filter((x) => x !== r.id),
			...(r.public ? {} : { sukromna: true as const }), ...(viewer && (viewer.admin || viewer.id === r.owner_id) ? { moja: true as const } : {})
		};
	});
}

/** Where one song fits and who said so; null for a song that is not there, is private to someone else or 18+. */
export function zaradeniePiesne(songId: number, viewer: Viewer) {
	const [p] = piesne(viewer, [songId]);
	return p ? { ...p, clovek: !!look()[songId] } : null;
}

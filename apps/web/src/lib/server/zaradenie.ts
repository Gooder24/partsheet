import fs from 'node:fs';
import path from 'node:path';
import { detectUseInternationalNotation } from '@partsheet/engine';
import { all, dbFile } from './db.ts';
import type { User } from './auth.ts';
import type { Viewer } from './songs.ts';
import { tempos } from './songNotes.ts';
import { keyOf } from '#lib/key.ts';
import { bez } from '#lib/program/den.ts';
import { maAleluja, odhad, zhodaSMisalom } from '#lib/program/odhad.ts';
import { CASTI, jeKluc, OBDOBIA, ORD, ROLY, TEMY, type Piesen, type Zaradenie } from '#lib/program/typy.ts';
import zaklad from './zaradenie.json' with { type: 'json' };

// Where each song fits ("Hodí sa na" on its page). What a person saved is in data/zaradenie.json next to the database,
// { "<song id>": Zaradenie & { kto, kedy } }, which the sync never touches; under it lies zaradenie.json beside this
// file, the 433 songs sorted once by a computer; any other song is guessed from its words (lib/program/odhad.ts).
const file = path.join(path.dirname(dbFile), 'zaradenie.json');
type Ulozene = Record<string, Zaradenie & { kto: string; kedy: string }>;
type Zaklad = Zaradenie & { potvrdene: boolean; dvojniky?: number[] };
const ZAKLAD = zaklad as unknown as Record<string, Zaklad>;

const read = (): Ulozene => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {});

/** Saves where a song fits; null gives it back to the computer. */
export function saveZaradenie(user: User, songId: number, z: Zaradenie | null) {
	const all = read();
	if (z) all[songId] = { ...z, kto: user.username, kedy: new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Bratislava' }) };
	else delete all[songId];
	const tmp = `${file}.${process.pid}.tmp`;
	fs.writeFileSync(tmp, JSON.stringify(all, null, 2) + '\n');
	fs.renameSync(tmp, file);
}

/** When someone last said where a song fits, for the phone's copy of its page. */
export const zaradenieZmenene = () => new Map(Object.entries(read()).map(([id, z]) => [Number(id), z.kedy]));

/** The form of "Hodí sa na" as a Zaradenie; the order of casti, chvaly and temy is the order they were picked in. */
export function cleanZaradenie(form: FormData): Zaradenie {
	const zoznam = <T extends object>(name: string, co: T, max: number) => [...new Set(String(form.get(name) ?? '').split(','))].filter((x) => jeKluc(co, x)).slice(0, max) as (keyof T & string)[];
	const ord = form.get('ord'), zivost = Math.trunc(Number(form.get('zivost')));
	return {
		ord: jeKluc(ORD, ord) ? ord : null, casti: zoznam('casti', CASTI, 5), obdobia: zoznam('obdobia', OBDOBIA, 6), temy: zoznam('temy', TEMY, 5), chvaly: zoznam('chvaly', ROLY, 5),
		zivost: zivost >= 1 && zivost <= 5 ? zivost : 3, omsa: form.get('omsa') === 'on', adoracia: form.get('adoracia') === 'on', liturgicka: form.get('liturgicka') === 'on',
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

type Riadok = { id: number; title: string; artist: string | null; content: string; lyrics: string; modified: string; needs_review: number; public: number; nsfw: number; owner_id: number | null };
// what is read from the words (key, missal, guess) is kept until the song changes; the process holds a few hundred songs
type Vypocet = Pick<Piesen, 'key' | 'zaciatok' | 'aleluja'> & { odtlacok: string; odhad: Zaradenie };
const vypocty = new Map<number, Vypocet>();

function vypocet(r: Riadok, tags: string[], tempo: number | null): Vypocet {
	const odtlacok = `${r.modified}|${r.title}|${r.content.length}|${tags.join(',')}|${tempo}`, mam = vypocty.get(r.id);
	if (mam?.odtlacok === odtlacok) return mam;
	const x = { odtlacok, key: slovenskaTonina(r.content), zaciatok: zaciatok(r.lyrics), aleluja: maAleluja(`${r.title} ${r.lyrics}`), odhad: odhad({ ...r, tags, tempo }) };
	vypocty.set(r.id, x);
	return x;
}

/** Every song a programme may hold, with where it fits: the public ones, and the viewer's own private ones marked as
 *  such. `ids` narrows it. */
export function piesne(viewer: Viewer, ids?: number[]): Piesen[] {
	if (ids && !ids.length) return [];
	const rows = all<Riadok>(`SELECT id, title, artist, content, lyrics, modified, needs_review, public, nsfw, owner_id FROM songs
		WHERE (public = 1 OR owner_id = ?) AND nsfw = 0 ${ids ? `AND id IN (${ids.map(Math.trunc).join(',')})` : ''} ORDER BY id`, viewer?.id ?? null);
	const tags = new Map<number, string[]>();
	for (const t of all<{ song_id: number; name: string }>('SELECT st.song_id, t.name FROM song_tags st JOIN tags t ON t.id = st.tag_id' + (ids ? ` WHERE st.song_id IN (${ids.map(Math.trunc).join(',')})` : ''))) tags.set(t.song_id, [...(tags.get(t.song_id) ?? []), t.name]);
	const bpm = tempos(), ulozene = read();
	// the same song entered twice: the listed ones, and any two with one title and one first line
	const rovnake = new Map<string, number[]>();
	const kluc = (r: Riadok) => `${bez(r.title)}|${bez(zaciatok(r.lyrics))}`;
	for (const r of rows) rovnake.set(kluc(r), [...(rovnake.get(kluc(r)) ?? []), r.id]);
	return rows.map((r) => {
		const v = vypocet(r, tags.get(r.id) ?? [], bpm.get(r.id) ?? null), z = ZAKLAD[r.id], clovek = ulozene[r.id];
		const { ord, casti, obdobia, temy, chvaly, zivost, omsa, adoracia, liturgicka, poznamka }: Zaradenie = clovek ?? z ?? v.odhad;
		const zhoda = zhodaSMisalom(ord, r.lyrics);
		return {
			id: r.id, title: r.title.trim(), artist: (r.artist ?? '').trim(), key: v.key, ord, casti, obdobia, temy, chvaly, zivost, omsa, adoracia, liturgicka, poznamka,
			potvrdene: !!clovek || !!z?.potvrdene, naKontrolu: !!r.needs_review, zaciatok: v.zaciatok, aleluja: v.aleluja,
			...(zhoda === undefined ? {} : { zhoda }), dvojniky: [...new Set([...(z?.dvojniky ?? []), ...(rovnake.get(kluc(r)) ?? [])])].filter((x) => x !== r.id),
			...(r.public ? {} : { sukromna: true as const }), ...(viewer && (viewer.admin || viewer.id === r.owner_id) ? { moja: true as const } : {})
		};
	});
}

/** Where one song fits and who said so; null for a song that is not there, is private to someone else or 18+. */
export function zaradeniePiesne(songId: number, viewer: Viewer) {
	const [p] = piesne(viewer, [songId]);
	return p ? { ...p, clovek: !!read()[songId] } : null;
}

import type { Den, Obdobie } from '#lib/program/typy.ts';
import { plusDni } from '#lib/program/den.ts';
import dataRaw from './kalendar.json?raw';

// The liturgical calendar of Slovakia to the end of 2037, made by scripts/kalendar (its README says from what and how
// to make it longer). kalendar.json keeps every celebration once and every day as "id|year|season|other names|its own
// name|its own colour". Parsed lazily so sites without programmes never hold the full calendar in heap.
type Slavenie = { n: string; r: string; f: string; p?: 1 };
type Citania = { c?: string[]; z?: string; e?: string; sk?: 1; o?: string; t?: string[] };
type KalendarData = { slavenia: Record<string, Slavenie>; citania: Record<string, Citania>; dni: Record<string, string> };
let parsed: KalendarData | null = null;
const loadData = () => (parsed ??= JSON.parse(dataRaw) as KalendarData);

/** One day by its key ("2026-12-24", its evening Mass "2026-12-24v"), undefined when the calendar does not have it. */
export function den(kluc: string): Den | undefined {
	const { dni, slavenia, citania } = loadData();
	const zapis = dni[kluc];
	if (!zapis) return undefined;
	const [id, rok, obdobie, dalsie = '', nazov = '', farba = ''] = zapis.split('|');
	const s = slavenia[id], c = citania[`${id}|${rok}`] ?? citania[id];
	return {
		d: kluc.slice(0, 10), ...(kluc.endsWith('v') ? { vecer: true as const } : {}), id, nazov: nazov || s.n, stupen: s.r, farba: farba || s.f, obdobie: obdobie as Obdobie, rok,
		prikazany: !!s.p, dalsie: dalsie ? dalsie.split(',').map((x) => slavenia[x].n) : [],
		...(c?.e ? { citania: { c: c.c ?? [], z: c.z ?? '', e: c.e, ...(c.sk ? { sk: c.sk } : {}) } } : {}),
		evanjelium: c?.o ?? '', temy: c?.t ?? []
	};
}

/** Every day from one date to another, each with its evening Mass after it. */
export function dniMedzi(od: string, po: string): Den[] {
	const l: Den[] = [];
	for (let d = od; d <= po; d = plusDni(d, 1)) for (const k of [d, `${d}v`]) { const x = den(k); if (x) l.push(x); }
	return l;
}

/** Today in Slovakia. */
export const dnes = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Bratislava' });

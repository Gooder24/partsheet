import type { Den, Obdobie } from '#lib/program/typy.ts';
import { plusDni } from '#lib/program/den.ts';
import data from './kalendar.json' with { type: 'json' };

// The liturgical calendar of Slovakia to the end of 2037, made by scripts/kalendar (its README says from what and how
// to make it longer). kalendar.json keeps every celebration once and every day as "id|year|season|other names|its own
// name|its own colour".
type Slavenie = { n: string; r: string; f: string; p?: 1 };
type Citania = { c?: string[]; z?: string; e?: string; sk?: 1; o?: string; t?: string[] };
const slavenia = data.slavenia as unknown as Record<string, Slavenie>;
const citania = data.citania as unknown as Record<string, Citania>;
const dni = data.dni as Record<string, string>;

/** One day by its key ("2026-12-24", its evening Mass "2026-12-24v"), undefined when the calendar does not have it. */
export function den(kluc: string): Den | undefined {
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

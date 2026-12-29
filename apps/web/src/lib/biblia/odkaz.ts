import { KNIHY, type Kniha } from './knihy.ts';

// References to the Bible as Slovak liturgical books write them: "Jn 1, 1-18", "Ž 80, 2+3bc. 15-16", "Mk 2, 23 – 3, 6",
// "Iz 63, 16d-17. 19de; 64, 2c-7", and as people type them: "ján 3 16", "1kor13,4-7", "žalm 23".

/** Verses from one place to another in one book; the verse 0 is the beginning of the chapter, KONIEC its end. */
export interface Usek { k1: number; v1: number; k2: number; v2: number }
export interface Odkaz { kniha: Kniha; useky: Usek[] }
export const KONIEC = 999;
/** A place in the Bible as a programme keeps it: "b:Jn 1, 1-18" the words alone, "m:…" as a reading of a Mass, with what
 *  the people answer; "b@ekum:…" from another translation (server/biblia.ts). */
export const odkazBiblie = (miesto: string, omsa = false, preklad = '') => `${omsa ? 'm' : 'b'}${preklad ? `@${preklad}` : ''}:${miesto}`;
export function zBiblie(odkaz: string): { omsa: boolean; preklad: string; miesto: string } | null {
	const m = /^([bm])(?:@([a-z0-9]{1,12}))?:(.+)$/.exec(odkaz);
	return m && { omsa: m[1] === 'm', preklad: m[2] ?? '', miesto: m[3] };
}
const JEDNA_KAPITOLA = new Set(['Abd', 'Flm', '2 Jn', '3 Jn', 'Júd']);

const bez = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
// what people call the books besides the mark and the words of the name
const INAK: Record<string, string> = { Gn: 'genesis', Dt: 'deuteronomium', 'Ž': 'zalm zalmy zalmu z', Pies: 'velpiesen', Kaz: 'kohelet', Mt: 'matus', Mk: 'marek', Lk: 'lukas', Jn: 'jan', Zjv: 'zjavenie apokalypsa zjaveniejana', Sk: 'skutky', Sir: 'sirach' };
const VSEOBECNE = new Set(['kniha', 'list', 'prva', 'druha', 'prvy', 'druhy', 'treti', 'evanjelium', 'podla', 'apostolov', 'apostola']);
const MENA = KNIHY.map((k) => {
	const c = /^\d/.exec(k.zn)?.[0] ?? '';
	const slova = k.zn === 'Zjv' ? [] : bez(k.nazov).split(' ').filter((w) => !VSEOBECNE.has(w));
	return { k, c, zn: bez(k.zn).replace(' ', ''), slova: [...slova, slova.join(''), bez(k.nazov).replace(/ /g, ''), ...(INAK[k.zn]?.split(' ') ?? [])] };
});

/** The books whose name or mark starts with what was typed, an exact mark first. */
export function najdiKnihy(text: string): Kniha[] {
	const t = bez(text).replace(/\b(kniha|list|evanjelium|podla|sv\.|svat\w+|proroka|apostola)\s*/g, '').replace(/^\s*(prv[ay]|i)\b/, '1').replace(/^\s*(druh[ay]|ii)\b/, '2').replace(/^\s*(treti|iii)\b/, '3').replace(/[^a-z0-9]/g, '');
	const m = /^(\d?)([a-z]+)$/.exec(t);
	if (!m) return [];
	const [, c, slovo] = m;
	const presne = MENA.filter((x) => x.zn === t);
	// "jana" and "jan", "matusa" and "matus": the case of a name does not matter
	const podobne = MENA.filter((x) => x.c === c && !presne.includes(x) && slovo.length > 1 && (x.zn.startsWith(t) || x.slova.some((w) => w.startsWith(slovo) || (w.length > 3 && slovo.startsWith(w.slice(0, -1)) && slovo.length <= w.length + 2))));
	return [...presne, ...podobne].map((x) => x.k);
}

/** What follows the book: "3, 16-18. 20; 4, 1"; null when it is not a place in it. */
function useky(text: string, jedna: boolean): Usek[] | null {
	const t = text.toLowerCase().replace(/\(\d+\)/g, '').replace(/[–—−]/g, '-').replace(/\s*-\s*/g, '-').replace(/:/g, ',').replace(/\s*,\s*/g, ',').trim()
		.replace(/^(\d+) (?=\d)/, '$1,').replace(/\s*([.;+])\s*/g, '$1').replace(/[.;+,-]$/, '');
	if (!t) return [{ k1: 1, v1: 0, k2: jedna ? 1 : 0, v2: KONIEC }];
	const out: Usek[] = [];
	let kap = jedna ? 1 : 0;
	for (const cast of t.split(';')) {
		const m = /^(\d+),(.+)$/.exec(cast);
		if (m) kap = Number(m[1]);
		else if (!jedna) {
			const cele = /^(\d+)(?:-(\d+))?$/.exec(cast);
			if (!cele) return null;
			kap = Number(cele[2] ?? cele[1]);
			out.push({ k1: Number(cele[1]), v1: 0, k2: kap, v2: KONIEC });
			continue;
		}
		for (const kus of (m ? m[2] : cast).split(/[.+]/)) {
			const v = /^(\d+)[a-z]*(?:-(?:(\d+),)?(\d+)[a-z]*)?$/.exec(kus.trim());
			// "3b-c" is one verse
			const casti = v ?? /^(\d+)[a-z]+-[a-z]+$/.exec(kus.trim());
			if (!casti) return null;
			const k2 = v?.[2] ? Number(v[2]) : kap;
			out.push({ k1: kap, v1: Number(casti[1]), k2, v2: Number(v?.[3] ?? casti[1]) });
			kap = k2;
		}
	}
	return out.every((u) => u.k1 > 0 && (u.k2 > u.k1 || (u.k2 === u.k1 && u.v2 >= u.v1))) ? out : null;
}

/** The place someone wrote, null when it is not one. A book alone counts only when `ajKniha`: "ján" can be a word too. */
export function citajOdkaz(text: string, ajKniha = false): Odkaz | null {
	const m = /^\s*((?:\d\s*\.?\s*)?[^\d]+?)\.?\s*(\d.*)?$/.exec(text.replace(/^\s*\([^)]*\)/, '')); // "(Ch) Lk 1, 46-48": a canticle in the place of a psalm
	if (!m || (!m[2] && !ajKniha)) return null;
	const kniha = najdiKnihy(m[1])[0];
	if (!kniha) return null;
	const u = useky(m[2] ?? '', JEDNA_KAPITOLA.has(kniha.zn));
	return u && { kniha, useky: m[2] ? u : [{ k1: 1, v1: 0, k2: 1, v2: KONIEC }] };
}

/** The place as liturgical books write it; the same place always gives the same text. */
export function pisOdkaz({ kniha, useky }: Odkaz): string {
	const jedna = JEDNA_KAPITOLA.has(kniha.zn);
	let kap = 0, out = kniha.zn;
	for (const u of useky) {
		const cela = u.v1 === 0 && u.v2 === KONIEC;
		if (cela) { if (!(jedna && u.k1 === 1)) out += `${kap ? ';' : ''} ${u.k1}${u.k2 > u.k1 ? `-${u.k2}` : ''}`; kap = u.k2; continue; }
		out += u.k1 === kap ? '. ' : jedna ? ' ' : `${kap ? ';' : ''} ${u.k1}, `;
		out += u.k2 > u.k1 ? `${u.v1} – ${u.k2}, ${u.v2}` : u.v2 > u.v1 ? `${u.v1}-${u.v2}` : `${u.v1}`;
		kap = u.k2;
	}
	return out;
}

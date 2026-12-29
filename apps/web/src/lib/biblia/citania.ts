import type { Den, Tema } from '#lib/program/typy.ts';
import type { Odsek, Telo } from '#lib/program/telo.ts';

// The readings of a day as the bishops' calendar (lc.kbs.sk) has them, word for word as they are read at Mass.
export interface Citanie {
	co: 'citanie' | 'zalm' | 'sekvencia' | 'evanjelium';
	/** "Čítanie z Knihy Sirachovho syna" */
	nadpis: string;
	odkaz: string;
	/** the sentence that says what it is about */
	veta: string;
	odseky: Odsek[];
	/** the refrain of a psalm, the verse before the Gospel */
	refren?: string;
	vers?: string;
	/** a shorter form or another choice of the one before it */
	alebo?: true;
}
export interface Sekcia { meno: string; l: Citanie[] }
/** What the editor needs of a reading: its number among all readings of the day, without the text. */
export interface VyberCitania extends Pick<Citanie, 'co' | 'odkaz' | 'veta' | 'alebo'> { i: number; sekcia: string; zaciatok: string; temy?: Tema[] }

const rovnaky = (a: string, b: string) => a.replace(/[\s–-]+/g, '') === b.replace(/[\s–-]+/g, '');
/** The Mass of the day among those the page has: the one with the Gospel of the calendar, else by the time of the day. */
export function sekciaDna(sekcie: readonly Sekcia[], den: Pick<Den, 'vecer' | 'citania'>): number {
	const e = den.citania?.e, podla = e ? sekcie.findIndex((s) => s.l.some((c) => c.co === 'evanjelium' && rovnaky(c.odkaz, e))) : -1;
	if (podla >= 0) return podla;
	const vecer = sekcie.findIndex((s) => /vigília|večer/i.test(s.meno));
	return den.vecer ? (vecer >= 0 ? vecer : sekcie.length - 1) : Math.max(0, sekcie.findIndex((s) => !/vigília|večer/i.test(s.meno)));
}
/** Which reading stands at which place of the Mass, from the first Mass of the list. A Gospel read before all readings (the procession of Palm Sunday) has none. */
export function naMiesta(l: readonly VyberCitania[]): { citanie1?: VyberCitania; zalm?: VyberCitania; citanie2?: VyberCitania; sekvencia?: VyberCitania; evanjelium?: VyberCitania } {
	const h = l.filter((c) => !c.alebo && c.sekcia === l[0].sekcia), citania = h.filter((c) => c.co === 'citanie');
	return { citanie1: citania[0], zalm: h.find((c) => c.co === 'zalm'), citanie2: citania[1], sekvencia: h.find((c) => c.co === 'sekvencia'), evanjelium: h.filter((c) => c.co === 'evanjelium').at(-1) };
}

/** The Masses these readings are of, each by its first reading. The calendar calls them "PRIKÁZANÁ SLÁVNOSŤ: Narodenie Pána
 *  (slávnosť), Na úsvite": what they have in common is said above them, so only what tells them apart stays. */
export function sady(l: readonly VyberCitania[]): { i: number; meno: string }[] {
	const s = l.filter((c, i) => l.findIndex((x) => x.sekcia === c.sekcia) === i), spolu = s[0]?.sekcia.replace(/[^,]*$/, '') ?? '';
	const kolko = s.length > 1 && spolu && s.every((c) => c.sekcia.startsWith(spolu)) ? spolu.length : 0;
	return s.map((c) => ({ i: c.i, meno: c.sekcia.slice(kolko).replace(/^[\p{Lu} ]+: /u, '').trim() || c.sekcia }));
}
/** The readings with those of the Mass that starts at the reading `i` first. */
export function odSady(l: readonly VyberCitania[], i: number): VyberCitania[] {
	const s = l.find((c) => c.i === i)?.sekcia ?? l[0]?.sekcia;
	return [...l.filter((c) => c.sekcia === s), ...l.filter((c) => c.sekcia !== s)];
}

/** What a row of the programme says of a reading: the place in the Bible, and the refrain or what it is about. */
export const popisCitania = (c: Pick<VyberCitania, 'co' | 'odkaz' | 'veta' | 'zaciatok'>) => ({ t: c.odkaz || 'Čítanie', a: c.co === 'zalm' ? c.zaciatok : c.veta || c.zaciatok });
export const MINUTY = { citanie: 2, zalm: 2, sekvencia: 1, evanjelium: 3 } as const;
/** The number of a reading in a saved programme: "c:2027-01-03:0" as it is read at Mass, with the greeting and the answers, "a:…" outside of it. */
export const odkazCitania = (d: string, i: number, omsa: boolean) => `${omsa ? 'c' : 'a'}:${d}:${i}`;
const CITANIE = /^([ac]):(\d{4}-\d\d-\d\d):(\d{1,2})$/;
export function zOdkazu(odkaz: string): { omsa: boolean; d: string; i: number } | null {
	const m = CITANIE.exec(odkaz);
	return m && { omsa: m[1] === 'c', d: m[2], i: Number(m[3]) };
}

const k = (t: string) => ({ t, kto: 'k' as const }), lud = (t: string) => ({ t, kto: 'l' as const });
/** The words of a reading; at Mass with the verse before the Gospel, the greeting and what the people answer (Order of Mass 10-16). */
export function teloCitania(c: Citanie, omsa: boolean): Telo {
	if (c.co === 'zalm') {
		const refren = c.refren ? [lud(c.refren)] : [];
		return { uvod: ['Žalm', c.odkaz], odseky: refren.length ? [{ r: refren }, ...c.odseky.flatMap((o): Odsek[] => [o, { r: refren, spolu: true }])] : c.odseky };
	}
	const uvod = [c.nadpis, c.odkaz, c.veta].filter(Boolean);
	if (!omsa || c.co === 'sekvencia') return { uvod, odseky: c.odseky };
	if (c.co === 'citanie') return { uvod, odseky: [...c.odseky, { r: [k('Počuli sme Božie slovo.'), lud('Bohu vďaka.')] }] };
	// the Passion is read without the greeting
	const pasie = /pašie|umučenie/i.test(c.nadpis);
	return { ...(pasie ? { uvod } : {}), odseky: [
		...(c.vers ? [{ r: [{ t: c.vers }] }] : []), ...(pasie ? [] : [{ r: [k('Pán s vami.'), lud('I s duchom tvojím.'), k(`${c.nadpis}.`), lud('Sláva tebe, Pane.')] }]),
		...c.odseky, { r: [k('Počuli sme slovo Pánovo.'), lud('Chvála tebe, Kriste.')] }
	] };
}

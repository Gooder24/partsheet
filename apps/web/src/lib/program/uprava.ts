import type { Piesen, Polozka, Tema, Zadanie } from './typy.ts';
import { nehodiSa, ORD } from './typy.ts';
import { bez } from './den.ts';
import { bodyCast, kandidati, miesta, naPolozku, zakaz, zJks, zostav, zPiesne, type Kandidat, type Kniha, type Miesto } from './navrh.ts';
import { DESIATKY, RUZENCE, VSETKY_MODLITBY } from './ruzenec.ts';
import { naMiesta, zOdkazu } from '#lib/biblia/citania.ts';

// What a person does with a proposal in the editor: picks another song, leaves a place out, adds a line. Only the
// choices are kept; the titles, keys, reasons and warnings are worked out again for the day and the neighbours.

/** What stands on a line instead of a song: a prayer, a reading or a place in the Bible, a text of one's own. */
export interface Obsah { modlitba?: string; odkaz?: string; text?: string; t?: string; a?: string; min?: number; zdroj?: string }
/** A song (its id) or a hymn (its number with a minus) picked for a place; `k` a key that stays whatever its neighbours,
 *  `ulozena` it is there only because the programme was saved with it. */
interface Volba extends Obsah { id?: number; k?: string | null; ulozena?: true }
interface Pridany extends Obsah { miesto: string; po: string; id?: number }
export interface Uprava {
	rucne: ReadonlyMap<string, Volba>;
	vynechane: ReadonlySet<string>;
	pridane: readonly Pridany[];
	/** what the places they did not touch showed at their last change (podrz): a change of one place leaves the others be */
	navrhnute: ReadonlyMap<string, number>;
	/** the places in the order a person gave them, empty while it is the usual one */
	poradie: readonly string[];
}
export const BEZ_ZMENY: Uprava = { rucne: new Map(), vynechane: new Set(), pridane: [], navrhnute: new Map(), poradie: [] };
export const zmenene = (u: Uprava) => !!(u.rucne.size || u.vynechane.size || u.pridane.length || u.poradie.length);
/** Moves a line of the programme `l` to another place in it; every other line keeps its order. */
export function presun(u: Uprava, l: readonly Polozka[], miesto: string, na: number): Uprava {
	const m = l.map((x) => x.miesto).filter((x) => x !== miesto);
	if (na < 0 || na > m.length || m.length === l.length) return u;
	m.splice(na, 0, miesto);
	const pridane = new Map(u.pridane.map((p) => [p.miesto, p]));
	// each added line stands under the one before it now
	return { ...u, poradie: m.filter((x) => !pridane.has(x)), pridane: m.flatMap((x, i) => { const p = pridane.get(x); return p ? [{ ...p, po: m[i - 1] ?? '' }] : []; }) };
}
/** Opens these places to a new proposal, except where a person picked the song themselves. */
export function nanovo(u: Uprava, kde: (miesto: string) => boolean): Uprava {
	return { ...u, rucne: new Map([...u.rucne].filter(([m, v]) => !(kde(m) && v.id && v.ulozena))), navrhnute: new Map([...u.navrhnute].filter(([m]) => !kde(m))) };
}
/** The places of a Mass with its readings. */
const CITANIA: Record<string, string> = { evanjelium: 'evanjelium', zalm: 'žalm', citanie1: 'prvé čítanie', citanie2: 'druhé čítanie' };
/** Without the readings a person picked one by one: another Mass brings its own. */
export const bezVybranych = (u: Uprava): Uprava => ({ ...u, rucne: new Map([...u.rucne].filter(([m]) => !(m in CITANIA || m === 'sekvencia'))) });
/** What the readings of this Mass are about, those a person picked included, the Gospel first; each theme with the reading it comes from. */
export function temyCitani(z: Zadanie, u: Uprava): [Tema, string][] {
	if (!z.citania?.length) return [];
	const d = (z.citaniaZ ?? z.den).d, dna = naMiesta(z.citania) as Record<string, (typeof z.citania)[number] | undefined>, out = new Map<Tema, string>();
	for (const [m, meno] of Object.entries(CITANIA)) {
		const o = u.rucne.get(m)?.odkaz, c = o ? zOdkazu(o) : null, x = !o ? dna[m] : c?.d === d ? z.citania.find((y) => y.i === c.i) : undefined;
		// the calendar knows what the Gospel of its day is about better than its words do
		const temy = [...(m === 'evanjelium' && !o && !z.citaniaZ && x ? (z.den.temy as Tema[]) : []), ...(x?.temy ?? [])];
		for (const t of temy) if (!out.has(t)) out.set(t, meno);
	}
	return [...out];
}
/** The change `u` of the programme `l` on the screen, with the songs a person did not touch held where they are. */
export function podrz(u: Uprava, l: readonly Polozka[]): Uprava {
	// a place that is not on the screen (left out, or too long for the length) comes back with its song, unless another one has it now
	const mimo = [...u.navrhnute].filter(([m, id]) => !l.some((x) => x.miesto === m || x.id === id));
	return { ...u, navrhnute: new Map([...mimo, ...l.flatMap((x): [string, number][] => (x.id && !x.rucne ? [[x.miesto, x.id]] : []))]) };
}

/** The song `id` or another version of it. */
const taIsta = (kniha: Kniha, id: number) => {
	const dv = kniha.piesne.find((p) => p.id === id)?.dvojniky ?? [];
	return (x?: number) => x !== undefined && (x === id || dv.includes(x));
};
/** The line that has this song now, apart from the one at `okrem` and from what the rite itself puts there (JKS 317 before
 *  the blessing): a song picked for another place comes from it. */
export const kdeJe = (kniha: Kniha, l: readonly Polozka[], id: number, okrem: string) => l.find((x) => x.miesto !== okrem && x.mozno && taIsta(kniha, id)(x.id));
/** Takes an added line out; what was added under it goes under the line `pred`. */
export const bezRiadka = (u: Uprava, miesto: string, pred: string): Uprava => ({ ...u, pridane: u.pridane.filter((p) => p.miesto !== miesto).map((p) => (p.po === miesto ? { ...p, po: pred } : p)) });
/** A song is in a programme once: a place a person gave it before is open to a proposal again, a line they added with it goes. */
function uvolni(kniha: Kniha, u: Uprava, id: number, okrem: string): Uprava {
	const ta = taIsta(kniha, id);
	let v: Uprava = { ...u, rucne: new Map([...u.rucne].filter(([m, x]) => m === okrem || !ta(x.id))) };
	for (const { miesto } of u.pridane) {
		const p = v.pridane.find((x) => x.miesto === miesto)!;
		if (miesto !== okrem && ta(p.id)) v = bezRiadka(v, miesto, p.po);
	}
	return v;
}
/** A person's song for a place of the programme or for a line they added. */
export function daj(kniha: Kniha, u: Uprava, miesto: string, id: number): Uprava {
	const v = uvolni(kniha, u, id, miesto);
	return v.pridane.some((p) => p.miesto === miesto) ? { ...v, pridane: v.pridane.map((p) => (p.miesto === miesto ? { ...p, id } : p)) } : { ...v, rucne: new Map(v.rucne).set(miesto, { id }) };
}
/** The words a person gave to a line: another prayer or reading, their own text. */
export function dajObsah(u: Uprava, miesto: string, o: Obsah): Uprava {
	return u.pridane.some((p) => p.miesto === miesto) ? { ...u, pridane: u.pridane.map((p) => (p.miesto === miesto ? { miesto, po: p.po, ...o } : p)) } : { ...u, rucne: new Map(u.rucne).set(miesto, o) };
}
/** Without the readings of another day than `d`: what someone wrote or took from the Bible stays. */
export function bezCitani(u: Uprava, d: string): Uprava {
	const ine = (o: Obsah) => { const c = o.odkaz && zOdkazu(o.odkaz); return !!c && c.d !== d; };
	let v: Uprava = { ...u, rucne: new Map([...u.rucne].filter(([, x]) => !ine(x))) };
	for (const p of u.pridane) if (ine(p)) v = bezRiadka(v, p.miesto, v.pridane.find((x) => x.miesto === p.miesto)!.po);
	return v;
}
/** A line with words instead of a song. */
export function slovny(miesto: string, nazov: string, o: Obsah): Polozka {
	const spolu = { miesto, preco: [], rucne: true as const };
	if (o.modlitba) {
		const m = VSETKY_MODLITBY[o.modlitba], d = DESIATKY[o.modlitba];
		return { ...spolu, nazov: nazov || (d ? 'Desiatok ruženca' : 'Modlitba'), druh: 'modlitba', modlitba: o.modlitba, t: m.t, min: m.min, ...(d ? { a: `${RUZENCE[d.ruzenec].t}, ${d.n}. desiatok` } : {}) };
	}
	const zdroj = o.zdroj === undefined ? {} : { zdroj: o.zdroj };
	if (o.odkaz) return { ...spolu, nazov: nazov || 'Božie slovo', druh: 'slovo', odkaz: o.odkaz, t: o.t ?? '', a: o.a ?? '', min: o.min ?? 2, ...zdroj };
	return { ...spolu, nazov: nazov || 'Text', druh: 'vlastny', text: o.text ?? '', t: o.t ?? '', min: o.min ?? 2, ...zdroj };
}
const obsahom = (x: Obsah) => !!x.modlitba || !!x.odkaz || x.text !== undefined;
export const obsah = ({ modlitba, odkaz, text, t, a, min, zdroj }: Polozka): Obsah => (modlitba ? { modlitba } : { ...(odkaz ? { odkaz, t, a, min } : { text: text ?? '', t, min }), ...(zdroj === undefined ? {} : { zdroj }) });

/** A line added under another one. */
export function pridaj(kniha: Kniha, u: Uprava, novy: Pridany): Uprava {
	const v = { ...u, pridane: [novy, ...u.pridane] };
	return novy.id ? uvolni(kniha, v, novy.id, novy.miesto) : v;
}

/** A song or a hymn as something to choose, undefined when nobody here may see it. */
function kandidat(kniha: Kniha, id: number): Kandidat | undefined {
	if (id < 0) {
		const j = kniha.jks.find((x) => x.n === -id);
		return j && zJks(j);
	}
	const p = kniha.piesne.find((x) => x.id === id);
	return p && zPiesne(p);
}

/** Why a person should think twice about a song at this place: `zle` is against the day's rules, `inde` only says it is
 *  sorted elsewhere. */
function pozor(kniha: Kniha, k: Kandidat, m: Miesto | undefined, z: Zadanie): { zle: string; inde: string } {
	const p = k.p, inde = 'je zaradená inam';
	if (!p) return { zle: '', inde: 'v JKS je v inom oddiele' };
	const den = zakaz(p, z.den);
	if (p.sukromna) return { zle: 'je súkromná, ostatní ju v programe neuvidia', inde: '' };
	if (den) return { zle: den, inde: '' };
	if (nehodiSa(p)) return { zle: `do kostola sa nehodí${p.poznamka ? `: ${p.poznamka}` : ''}`, inde: '' };
	if (m?.ord) return { zle: '', inde: p.ord === m.ord ? '' : `nie je to ${ORD[m.ord]}` };
	if (m?.cast) return { zle: '', inde: bodyCast(kniha, p, m.cast, z, new Set()).nie };
	return { zle: '', inde: m?.rola && !p.chvaly.includes(m.rola) ? inde : '' };
}

/** The lines of the programme: the proposal with the person's changes in it. `zname` are lines of the saved programme
 *  with songs this person cannot otherwise see. */
export function riadky(kniha: Kniha, z: Zadanie, u: Uprava, zname: readonly Polozka[] = []): Polozka[] {
	const kde = new Map(miesta(z).map((m) => [m.miesto, m]));
	const polozka = (miesto: string, nazov: string, v: Volba): Polozka => {
		if (obsahom(v)) return slovny(miesto, nazov, v);
		const k = kandidat(kniha, v.id!), x = k ? naPolozku({ miesto, nazov }, k) : { ...(zname.find((y) => y.id === v.id) ?? naPolozku({ miesto, nazov }, undefined, 'Pieseň už nie je v spevníku')), miesto, nazov, preco: [] };
		return { ...x, rucne: true, ...(v.k !== undefined ? { k: v.k, pk: x.k } : {}) };
	};
	const l = zostav(kniha, z, {
		rucne: new Map([...u.rucne].filter(([m]) => kde.has(m)).map(([m, v]) => [m, polozka(m, '', v)])), vynechane: u.vynechane, navrhnute: u.navrhnute, poradie: u.poradie,
		pridane: u.pridane.map((p) => ({ po: p.po, x: polozka(p.miesto, obsahom(p) ? '' : 'Pieseň', p) }))
	});
	return l.map((x, i) => {
		if (!x.rucne || !x.id) return x;
		const m = kde.get(x.miesto), k = moznosti(kniha, z, l, x.miesto, i).find((y) => y.id === x.id), p = kandidat(kniha, x.id);
		const { zle, inde } = p ? pozor(kniha, p, m, z) : { zle: '', inde: '' };
		const ton = x.preco.filter((s) => s.includes('aby nadviazala')), pohnuta = !!x.pk && x.pk !== x.k;
		return { ...x, preco: [...(k?.preco.filter((s) => !(pohnuta && s.startsWith('nadväzuje')) && !(x.varovanie && s.startsWith('text sa líši'))) ?? [inde].filter(Boolean)), ...ton], ...(zle ? { varovanie: `Pozor: ${zle}.` } : {}) };
	});
}

/** What may stand at a place instead of what is there, best first, without the songs the programme has elsewhere. */
export function moznosti(kniha: Kniha, z: Zadanie, l: readonly Polozka[], miesto: string, i = l.findIndex((x) => x.miesto === miesto)): Kandidat[] {
	const m = miesta(z).find((x) => x.miesto === miesto);
	if (!m) return [];
	const pred = z.typ !== 'omsa' && l[i - 1]?.druh === 'piesen' ? (l[i - 1].k ?? null) : null;
	return kandidati(kniha, m, z, new Set(l.flatMap((x) => (x.id && x.miesto !== miesto ? [x.id] : []))), pred).filter((k) => k.b > -90);
}

/** The next song for a place, round and round its twelve best. */
export function dalsia(kniha: Kniha, z: Zadanie, l: readonly Polozka[], miesto: string): { id: number } | null {
	const k = moznosti(kniha, z, l, miesto).slice(0, 12), teraz = l.find((x) => x.miesto === miesto)?.id;
	const i = k.findIndex((x) => x.id === teraz), n = k[(i + 1) % k.length];
	return n && n.id !== teraz ? { id: n.id } : null;
}

interface Najdena { k: Kandidat; preco: string; zle: boolean }
// the texts a search reads, without diacritics: the same at every key
const bezZnakov = new Map<string, string>();
const hladane = (s: string) => {
	let h = bezZnakov.get(s);
	if (h === undefined) bezZnakov.set(s, (h = bez(s)));
	return h;
};
const podlaMena = new Intl.Collator('sk');
/** What the picker shows at once. */
const KOLKO = 8;
/** Songs and hymns for what someone typed in the picker: a title, an artist, the first line or a hymn's number; with
 *  nothing typed the best ones for the place (`navrhnute`). `miesto` is null when a song is being added. */
export function najdiPiesen(kniha: Kniha, z: Zadanie, l: readonly Polozka[], miesto: string | null, text: string, navrhnute = miesto ? moznosti(kniha, z, l, miesto) : []): Najdena[] {
	const q = bez(text), m = miesta(z).find((x) => x.miesto === miesto);
	if (!q) return navrhnute.slice(0, KOLKO).map((k) => ({ k, preco: k.preco.join(' · '), zle: false }));
	const podla = new Map(navrhnute.map((k) => [k.id, k])), vPrograme = l.filter((x) => x.miesto !== miesto).flatMap((x) => x.id ?? []);
	const cislo = /^(jks )?(\d{1,3})$/.exec(q)?.[2];
	const uz = (p: Piesen) => vPrograme.some((id) => id === p.id || p.dvojniky.includes(id));
	// how well the text fits comes first (4 a hymn's number to 1 somewhere in it), what the place says second: a worse fit
	// is weighed only when the better ones do not fill the picker
	const sedi: (() => Najdena & { nie: boolean })[][] = [[], [], [], []];
	for (const p of kniha.piesne) {
		if (cislo) break;
		const t = hladane(p.title), kde = t.startsWith(q) ? 3 : t.includes(q) ? 2 : hladane(p.artist).includes(q) || hladane(p.zaciatok).includes(q) ? 1 : 0;
		if (kde) sedi[4 - kde].push(() => {
			const n = podla.get(p.id), k = n ?? zPiesne(p), w = n ? { zle: '', inde: '' } : pozor(kniha, k, m, z);
			const nie = uz(p) ? 'už je v programe' : w.zle || w.inde;
			return { k, preco: nie || k.preco.join(' · ') || p.zaciatok, zle: !!w.zle || uz(p), nie: !!nie };
		});
	}
	for (const j of kniha.jks) if (cislo ? j.n === Number(cislo) : hladane(j.t).includes(q)) sedi[cislo ? 0 : 3].push(() => {
		const n = podla.get(-j.n), nie = vPrograme.includes(-j.n) ? 'už je v programe' : n || !miesto ? '' : 'v JKS je v inom oddiele';
		return { k: n ?? zJks(j), preco: nie || (n?.preco.join(' · ') ?? ''), zle: nie === 'už je v programe', nie: !!nie };
	});
	const out: (Najdena & { nie: boolean })[] = [];
	for (const l of sedi) if (out.length < KOLKO) out.push(...l.map((f) => f()).sort((a, b) => Number(a.nie) - Number(b.nie) || podlaMena.compare(a.k.t, b.k.t)));
	return out.slice(0, KOLKO).map(({ k, preco, zle }) => ({ k, preco, zle }));
}

const SLOVNE: ReadonlySet<Polozka['druh']> = new Set(['modlitba', 'slovo', 'vlastny']);
/** The choices that make a saved programme again: every song it has stays, and what it lacks was left out. */
export function otvor(kniha: Kniha, z: Zadanie, polozky: readonly Polozka[]): Uprava {
	const kde = new Map(miesta(z).map((m) => [m.miesto, m])), rucne = new Map<string, Volba>(), pridane: Pridany[] = [];
	for (const [i, x] of polozky.entries()) {
		if (!kde.has(x.miesto)) pridane.push({ miesto: x.miesto, po: polozky[i - 1]?.miesto ?? '', ...(SLOVNE.has(x.druh) ? obsah(x) : { id: x.id }) });
		else if (SLOVNE.has(x.druh)) {
			// what the place would have by itself nobody picked: it goes on changing with the day
			const p = kde.get(x.miesto)!.pevne;
			if (!p || p.modlitba !== x.modlitba || p.odkaz !== x.odkaz || p.text !== x.text || (x.druh === 'vlastny' && p.t !== x.t) || x.zdroj !== undefined) rucne.set(x.miesto, obsah(x));
		} else if (x.id && x.id !== kde.get(x.miesto)!.pevne?.id) rucne.set(x.miesto, { id: x.id, ulozena: true });
	}
	const ako = polozky.flatMap((x) => (kde.has(x.miesto) ? [x.miesto] : [])), zvycajne = [...kde.keys()].filter((m) => ako.includes(m));
	const u: Uprava = { rucne, vynechane: new Set([...kde.keys()].filter((m) => !polozky.some((x) => x.miesto === m))), pridane: pridane.filter((p) => p.id || obsahom(p)), navrhnute: new Map(), poradie: ako.some((m, i) => m !== zvycajne[i]) ? ako : [] };
	// a key the proposal would not give was set by a person on the song's page: it stays
	for (const x of polozky) {
		const v = rucne.get(x.miesto);
		if (v && x.druh === 'piesen' && riadky(kniha, z, u, polozky).find((y) => y.miesto === x.miesto)?.k !== x.k) rucne.set(x.miesto, { ...v, k: x.k });
	}
	return u;
}

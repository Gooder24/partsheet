import type { Cast, Den, Druh, Jks, Minuly, Obdobie, Ord, Piesen, Polozka, Rola, Tema, Typ, Zadanie } from './typy.ts';
import { NALADY, ORD, TEMY } from './typy.ts';
import { bez, PIESEN_OBDOBIA, pravidla } from './den.ts';
import { nadviaz, skok } from './ton.ts';
import { DESIATKY, desiatokDna, RUZENCE, VSETKY_MODLITBY } from './ruzenec.ts';
import { navrhnuteProsby, navrhnuteZamyslenie } from './prosby.ts';
import { MINUTY, naMiesta, odkazCitania, popisCitania, type VyberCitania } from '#lib/biblia/citania.ts';
import { citajOdkaz, odkazBiblie, pisOdkaz } from '#lib/biblia/odkaz.ts';

// The proposal: every place of the programme takes the song with the most points among those the day allows. No
// network and no AI, the same day and songs always give the same programme, till a person asks for another one (zamiesaj).

/** Hymns of the JKS that belong to a Mass with youth songs too, by their number. A hymn from this list competes with
 *  the youth songs as an equal; any other one is proposed there only when no song fits (the picker finds them all).
 *  Karchi names them. */
export const JKS_K_MLADEZNICKYM: ReadonlySet<number> = new Set([]);

/** What a programme is put together from. */
export interface Kniha {
	piesne: Piesen[];
	jks: Jks[];
	/** programmes saved before, without the one being edited */
	minule: Minuly[];
	/** how many songbooks and programmes of this person a song is in */
	moje?: Readonly<Record<number, number>>;
}

/** 0 to 1, always the same for the same text: it turns the songs over from day to day. */
const nahoda = (s: string) => {
	let h = 2166136261;
	for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
	return (h >>> 0) / 2 ** 32;
};
/** The part of the points left to chance: little, unless a person wants another proposal. */
const los = (z: Zadanie, id: string) => (z.zamiesaj ? 26 * nahoda(`${z.den.d}:${id}:${z.zamiesaj}`) : 6 * nahoda(`${z.den.d}:${id}`));
const dniOd = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const kratko = (d: string) => { const [, m, n] = d.split('-').map(Number); return `${n}. ${m}.`; };
const uzJe = (p: Piesen, pouzite: Set<number>) => pouzite.has(p.id) || p.dvojniky.some((id) => pouzite.has(id));

/** Why the day forbids a song, '' when it may be sung. */
export function zakaz(p: Piesen, den: Den): string {
	const dnes: Obdobie[] = den.id === 'pentecost_sunday' ? ['duch', 'velka_noc'] : [den.obdobie];
	if (den.obdobie === 'post' && p.aleluja) return 'je v nej aleluja, v pôste sa nespieva';
	if (p.obdobia.length && !p.obdobia.some((x) => dnes.includes(x))) return `patrí do iného obdobia (${p.obdobia.map((x) => PIESEN_OBDOBIA[x]).join(', ')})`;
	if (p.temy.includes('narodenie') && den.obdobie !== 'vianoce' && !p.obdobia.length) return 'spieva o Vianociach';
	return '';
}

// songs for children, for one occasion or not whole: never proposed by themselves, the picker finds them and says why
const PRILEZITOST: [RegExp, RegExp | null][] = [
	[/Kvetnú/, /Kvetn/], [/Alžbet/, /Alžbet/], [/kňazov|národné|páry|púť|hymna mládežníckeho/i, null], [/zviera|slabik|humor|žartov|ukazov|ukazuj/i, null], [/útržok|úryvok|len začiatok|neúplný/i, null]
];
function zvlastna(p: Piesen, { den, tema }: Zadanie): { b: number; preco: string } | null {
	if (p.temy.includes('detska') && tema !== 'detska') return { b: -60, preco: 'detská pieseň' };
	for (const [z, d] of PRILEZITOST) if (z.test(p.poznamka)) return { b: d?.test(den.nazov) ? 30 : -60, preco: p.poznamka };
	return /anglick/i.test(p.poznamka) ? { b: -15, preco: p.poznamka } : null;
}

// the first place a song is sorted to counts the most
const VAHA = [30, 22, 16];

/** The points every song gets or loses for the day: its season, the themes of the Gospel, when it was sung last. */
function spolocne(kniha: Kniha, p: Piesen, z: Zadanie, pouzite: Set<number>, preco: string[]): number {
	const { den } = z;
	let b = 0;
	if (den.id === 'pentecost_sunday' && p.temy.includes('duch')) { b += 30; preco.push('o Duchu Svätom'); }
	else if (p.obdobia.length) { b += 28; preco.push(PIESEN_OBDOBIA[p.obdobia.find((x) => x === den.obdobie || x === 'duch') ?? p.obdobia[0]]); }
	const zCitani = z.podla === 'citania' && z.temyCitani?.length ? new Map(z.temyCitani) : null;
	const zhoda = p.temy.filter((m) => ((zCitani ? zCitani.has(m) : den.temy.includes(m)) || m === z.tema) && !(m === 'duch' && preco.length)).slice(0, 2);
	zhoda.forEach((_, i) => (b += (i ? 8 : 14) + (zCitani ? 10 : 0)));
	if (z.podla === 'nalada' && z.nalada) {
		const n = NALADY[z.nalada], kolko = p.temy.filter((m) => (n.temy as Tema[]).includes(m)).length;
		if (kolko) { b += kolko > 1 ? 30 : 22; preco.push(`nálada ${n.t}`); }
	}
	const hrava = z.podla === 'hudobnik' ? (kniha.moje?.[p.id] ?? 0) : 0;
	if (hrava) { b += Math.min(32, 12 * Math.log2(1 + hrava)); preco.push(`hrávaš ju (${hrava}×)`); }
	if (z.tema && p.temy.includes(z.tema as Tema)) b += 14;
	if (zhoda.length) preco.push(zhoda.map((m) => `${TEMY[m]}${zCitani?.has(m) ? ` (${zCitani.get(m)})` : ''}`).join(', '));
	const bola = kniha.minule.filter((m) => m.d <= den.d && (m.piesne.includes(p.id) || p.dvojniky.some((id) => m.piesne.includes(id)))).map((m) => m.d).sort().pop();
	if (bola && dniOd(bola, den.d) <= 60) { b -= 25; preco.push(`naposledy ${kratko(bola)}`); }
	if (p.potvrdene) b += 6;
	if (p.naKontrolu) b -= 5;
	if (!p.key) b -= 5;
	const zv = zvlastna(p, z);
	if (zv) { b += zv.b; preco.push(zv.preco); }
	if (uzJe(p, pouzite)) b -= 1000;
	return b + los(z, String(p.id));
}

// how lively a song may be at each place
const ZIVOST: Record<Cast, [number, number]> = { vstup: [3, 5], obetovanie: [1, 3], prijimanie: [1, 3], podakovanie: [1, 4], zaver: [3, 5] };

/** Points of a song at a place in the Mass; `nie` says why it is not proposed there. */
export function bodyCast(kniha: Kniha, p: Piesen, cast: Cast, z: Zadanie, pouzite: Set<number>): { b: number; preco: string[]; nie: string } {
	const pr = pravidla(z.den), preco: string[] = [], i = p.casti.indexOf(cast), maria = p.temy.includes('maria');
	let nie = p.ord ? 'je to časť omšového poriadku' : !p.casti.length ? `do omše sa nehodí${p.poznamka ? `: ${p.poznamka}` : ''}` : zakaz(p, z.den);
	if (!nie && i < 0) nie = 'je zaradená inam';
	// Our Lady at the entrance when the day speaks of her, at the other places only on her feasts, after communion never
	if (!nie && maria && cast !== 'zaver' && !(pr.maria && (cast === 'vstup' || (z.den.stupen !== 'SUNDAY' && cast !== 'podakovanie')))) nie = 'mariánska pieseň patrí na záver';
	let b = (i >= 0 ? VAHA[i] : 0) + spolocne(kniha, p, z, pouzite, preco);
	const pridaj = (o: string, veta: string, body: number) => { b += body; if (!preco.some((x) => x.includes(o))) preco.push(veta); };
	if (maria && cast === 'zaver' && !pr.maria) pridaj('Mária na záver', 'Mária na záver', 8);
	if (p.temy.includes('svati') && !pr.svati) b -= 25;
	if (cast === 'prijimanie' && p.temy.includes('eucharistia')) pridaj('Eucharistia', 'Eucharistia', 18);
	if (cast === 'obetovanie' && p.temy.includes('obeta')) pridaj('obeta', 'obeta a dary', 10);
	const o = z.podla === 'nalada' && z.nalada ? NALADY[z.nalada].zivost : 0;
	const [od, po] = (z.den.obdobie === 'post' ? [1, 3] : ZIVOST[cast]).map((x) => Math.min(5, Math.max(1, x + o)));
	b -= 6 * Math.max(0, od - p.zivost, p.zivost - po);
	if (z.druh === 'jks') b -= 40;
	return { b, preco, nie };
}

// Feasts with a heading of their own in the hymn book.
const JKS_DEN: Record<string, string> = {
	holy_innocents_martyrs: 'neviniatka', mary_mother_of_god: 'novy-rok', epiphany_of_the_lord: 'zjavenie', ash_wednesday: 'popolcova', palm_sunday_of_the_passion_of_the_lord: 'kvetna', holy_thursday_v: 'zeleny-stvrtok',
	ascension_of_the_lord: 'nanebovstupenie', pentecost_sunday: 'turice', most_holy_trinity: 'trojica', most_holy_body_and_blood_of_christ: 'bozie-telo', most_sacred_heart_of_jesus: 'srdce',
	nativity_of_the_blessed_virgin_mary: 'narodenie-pm', presentation_of_the_lord: 'obetovanie-pana', annunciation_of_the_lord: 'zvestovanie', immaculate_conception_of_the_blessed_virgin_mary: 'neposkvrnene', our_lady_of_sorrows: 'sedembolestna',
	joseph_spouse_of_mary: 'jozef', nativity_of_john_the_baptist: 'jan-krstitel', peter_and_paul_apostles: 'peter-pavol', cyril_constantine_the_philosopher_monk_and_methodius_michael_of_thessaloniki_bishop: 'cyril-metod',
	gorazd_of_moravia_and_companions: 'gorazd', all_saints: 'vsetkych-svatych', our_lord_jesus_christ_king_of_the_universe: 'krista-krala', holy_family_of_jesus_mary_and_joseph: 'rodina', dedication_of_the_lateran_basilica: 'posviacka',
	commemoration_of_all_the_faithful_departed: 'zosnuli', christmas_octave_day_7: 'koniec-roka'
};
// the verses that bring the gifts in the hymns "pri svätej omši"; to be checked in the printed book
const DARY: Record<number, string> = { 236: '8–9', 237: '4', 238: '5', 239: '6', 242: '4', 243: '6–7', 244: '4', 246: '4', 247: '4', 248: '4', 250: '2' };
const ANTIFONA = 'mariánska antifóna pre toto obdobie';

/** Points of a hymn at a place in the Mass, null when it does not belong there. */
export function bodyJks(j: Jks, cast: Cast, z: Zadanie, pouzite: Set<number>): { b: number; preco: string[] } | null {
	const { den } = z, o = den.obdobie, pr = pravidla(den), vRoku = den.d.slice(5);
	const apostol = den.stupen === 'FEAST' && /apošt/i.test(den.nazov), mucenik = den.stupen === 'FEAST' && /mučen/i.test(den.nazov);
	const sviatok = JKS_DEN[den.id] ?? (apostol ? 'apostol' : mucenik ? 'mucenik' : '');
	const zaklad = los(z, `j${j.n}`) - (pouzite.has(-j.n) ? 1000 : 0);
	const sem = (b: number, ...preco: string[]) => ({ b: zaklad + b, preco });
	if (j.u === 'antifona') {
		// Christmas keeps the Advent antiphon until 2 February, Lent's starts after it
		const ant = o === 'velka_noc' ? 312 : o === 'advent' || o === 'vianoce' || (o === 'cez_rok' && vRoku < '02-02') ? 308 : o === 'post' || (o === 'cez_rok' && vRoku < '04-01') ? 311 : 314;
		return cast === 'zaver' && j.n === ant ? sem(34, ANTIFONA) : null;
	}
	if (sviatok && j.u === sviatok && (cast === 'vstup' || cast === 'zaver' || cast === 'prijimanie')) return sem(cast === 'prijimanie' ? 38 : 60, 'v JKS priamo na tento deň');
	if (j.u === 'zosnuli') return null;
	if (cast === 'obetovanie') return DARY[j.n] ? sem(40, `sloha ${DARY[j.n]} o daroch, overiť v JKS`) : null;
	if (cast === 'prijimanie') return j.o === 'prijimanie' ? sem(36, 'na sväté prijímanie') : j.o === 'eucharistia' ? sem(38, 'k Oltárnej sviatosti') : null;
	if (cast === 'podakovanie') {
		if (j.o === 'vdaka' && (pr.gloria || o === 'cez_rok')) return sem(36, 'Te Deum, vďaka po prijímaní');
		return j.o === 'eucharistia' && /^(Chvál|Veleb|Klania|Buď|Pozdrav|Ctím)/.test(j.t) ? sem(30, 'klaňanie po prijímaní') : null;
	}
	if (j.u) return null; // another feast
	if (j.o === 'maria') return pr.maria ? sem(o === 'advent' ? 24 : 42, 'mariánsky deň') : cast === 'zaver' ? sem(24, 'Mária na záver') : null;
	if (j.o && j.o === o) {
		// in the Advent part the title says which hymns sing of the Annunciation
		const zvestovanie = o === 'advent' && /Panna|[Aa]njel|Gabriel|Mária|pozdravená/.test(j.t);
		if (zvestovanie) return pr.maria ? sem(56, PIESEN_OBDOBIA[o], 'Zvestovanie') : sem(32, PIESEN_OBDOBIA[o]);
		return sem(40, PIESEN_OBDOBIA[o]);
	}
	return j.o === 'omsa' && cast === 'vstup' && o === 'cez_rok' ? sem(40, 'na začiatok svätej omše') : null;
}

export interface Kandidat { druh: 'piesen' | 'jks'; id: number; t: string; a: string; k: string | null; preco: string[]; b: number; p?: Piesen }
// with nothing about the day to say, the reason is what the song is about
const oCom = (p: Piesen) => (p.ord ? [] : p.temy.length ? [p.temy.slice(0, 2).map((m) => TEMY[m]).join(', ')] : [p.zivost >= 4 ? 'živá' : p.zivost <= 2 ? 'pokojná' : 'stredné tempo']);
export const zPiesne = (p: Piesen, b = 0, preco: string[] = []): Kandidat => ({ druh: 'piesen', id: p.id, t: p.title, a: p.artist, k: p.key, preco, b, p });
export const zJks = (j: Jks, b = 0, preco: string[] = []): Kandidat => ({ druh: 'jks', id: -j.n, t: j.t, a: `JKS ${j.n}`, k: null, preco, b });
const zoradene = (l: Kandidat[]) => l.sort((a, b) => b.b - a.b);
const doJks = (n: number, druh: Druh) => (druh === 'jks' ? 12 : JKS_K_MLADEZNICKYM.has(n) ? 0 : -60);

export function kandidatiCast(kniha: Kniha, cast: Cast, z: Zadanie, pouzite: Set<number>): Kandidat[] {
	const l: Kandidat[] = [];
	for (const p of kniha.piesne) {
		if (p.sukromna) continue;
		const r = bodyCast(kniha, p, cast, z, pouzite);
		if (!r.nie && r.b > -100) l.push(zPiesne(p, r.b, r.preco.length ? r.preco : oCom(p)));
	}
	for (const j of kniha.jks) {
		const r = bodyJks(j, cast, z, pouzite);
		if (r && r.b > -100) l.push(zJks(j, r.b + doJks(j.n, z.druh), r.preco));
	}
	return zoradene(l);
}

const MESIACE = ['január', 'február', 'marec', 'apríl', 'máj', 'jún', 'júl', 'august', 'september', 'október', 'november', 'december'];
const cudzi = (p: Piesen) => /latinsky|agnus|sanctus/i.test(p.title + p.poznamka);
const inyText = (p: Piesen) => p.zhoda !== undefined && p.zhoda < 90;

// "M. Milučký" and "Marián Milučký" are one person
const autor = (p: Piesen) => bez(p.artist).split(/[ .]+/).pop() ?? '';
const naORD = Object.keys(ORD) as Ord[];
/** Who wrote more than one part of the Ordinary, with the parts there are. */
export function autoriOrd(piesne: readonly Piesen[]): { k: string; meno: string; casti: Ord[] }[] {
	const l = new Map<string, { k: string; meno: string; casti: Set<Ord> }>();
	for (const p of piesne) {
		const k = autor(p);
		if (!p.ord || p.sukromna || !k) continue;
		const a = l.get(k) ?? { k, meno: '', casti: new Set() };
		if (p.artist.length > a.meno.length) a.meno = p.artist;
		l.set(k, { ...a, casti: a.casti.add(p.ord) });
	}
	return [...l.values()].filter((a) => a.casti.size > 1).map((a) => ({ ...a, casti: naORD.filter((o) => a.casti.has(o)) })).sort((a, b) => b.casti.length - a.casti.length || a.meno.localeCompare(b.meno, 'sk'));
}
const odAutora = (p: Piesen, z: Zadanie) => z.ordinar === `a:${autor(p)}`;

/** The Ordinary stays the same for a month, so people learn it: the setting a saved Mass of the month has, else the one
 *  that comes first this month; unless a person wants another kind (`ordinar`). */
export function kandidatiOrd(kniha: Kniha, ord: Ord, z: Zadanie, pouzite: Set<number>): Kandidat[] {
	const mesiac = z.den.d.slice(0, 7), o = z.den.obdobie;
	const vMesiaci = kniha.minule.filter((m) => m.d.startsWith(mesiac)).sort((a, b) => a.d.localeCompare(b.d));
	const l = kniha.piesne.filter((p) => p.ord === ord && !p.sukromna && !uzJe(p, pouzite) && (!p.obdobia.length || p.obdobia.includes(o)) && !(o === 'post' && p.aleluja)).map((p) => {
		const preco: string[] = [], bola = vMesiaci.filter((m) => m.piesne.includes(p.id)).pop()?.d;
		let b = 20 * nahoda(`${mesiac}:${p.id}`) - (p.naKontrolu ? 4 : 0);
		if (odAutora(p, z)) { b += 200; preco.push(p.artist); }
		else if (z.ordinar === 'zive' || z.ordinar === 'pokojne') { b += 40 * (z.ordinar === 'zive' ? p.zivost - 3 : 3 - p.zivost); preco.push(p.zivost > 3 ? 'živá' : p.zivost < 3 ? 'pokojná' : 'stredné tempo'); }
		if (bola) { b += z.ordinar ? 5 : 60; preco.push(`rovnaká ako ${kratko(bola)}`); }
		if (inyText(p)) { b -= cudzi(p) ? 15 : 100; preco.push(cudzi(p) ? 'latinský text' : `text sa líši od misála (zhoda ${p.zhoda} %)`); }
		else if (p.zhoda !== undefined) preco.push('text podľa misála');
		return zPiesne(p, b, preco);
	});
	zoradene(l);
	if (l[0] && !z.ordinar && !l[0].preco[0]?.startsWith('rovnaká ako')) l[0].preco.unshift(`celý ${MESIACE[Number(mesiac.slice(5)) - 1]} rovnaká`);
	return l;
}

const CIEL: Record<Rola, number> = { otvorenie: 4, duch: 3, chvala: 4, vdaka: 4, poklona: 2, odovzdanie: 2, prosba: 2, maria: 2, poslanie: 4 };
/** Songs for a place in worship or adoration. `pred` is the key of the song right before it. */
export function kandidatiRola(kniha: Kniha, rola: Rola, z: Zadanie, pouzite: Set<number>, pred: string | null): Kandidat[] {
	const l: Kandidat[] = [], ticha = z.typ === 'adoracia';
	for (const p of kniha.piesne) {
		const i = p.chvaly.indexOf(rola);
		if (i < 0 || p.sukromna || p.ord || zakaz(p, z.den) || (ticha && rola !== 'maria' && !p.adoracia)) continue;
		const preco: string[] = [];
		let b = (VAHA[i] ?? VAHA[2]) + spolocne(kniha, p, z, pouzite, preco) - 4 * Math.abs(p.zivost - (ticha ? 2 : CIEL[rola]));
		if (p.temy.includes('maria') && rola !== 'maria') b -= 30;
		if (p.temy.includes('svati')) b -= 25;
		if (b < -100) continue;
		if (pred && p.key) {
			const s = skok(pred, p.key);
			b -= 3 * s;
			if (s <= 1) preco.push(`nadväzuje (${pred} → ${p.key})`);
		}
		l.push(zPiesne(p, b, preco.length ? preco : oCom(p)));
	}
	const antifona = rola === 'maria' && kniha.jks.find((j) => !pouzite.has(-j.n) && bodyJks(j, 'zaver', z, pouzite)?.preco[0] === ANTIFONA);
	if (antifona) l.push(zJks(antifona, 8, [ANTIFONA]));
	return zoradene(l);
}

/** The line of the programme a song or a hymn makes at a place. */
export function naPolozku(m: { miesto: string; nazov: string }, k: Kandidat | undefined, prazdne = ''): Polozka {
	const { miesto, nazov } = m;
	if (!k) return { miesto, nazov, druh: 'prazdne', t: prazdne, preco: [], min: 0, mozno: true };
	const p = k.p, inak = p && inyText(p) && !cudzi(p);
	return {
		miesto, nazov, druh: k.druh, id: k.id, t: k.t, a: k.a, k: k.k, preco: inak ? k.preco.filter((s) => !s.startsWith('text sa líši')) : k.preco, min: p ? (p.zivost >= 4 ? 4 : 5) : 4, mozno: true,
		...(p?.naKontrolu ? { naKontrolu: true as const } : {}), ...(p && !p.potvrdene && !p.ord ? { pocitac: true as const } : {}),
		...(inak ? { varovanie: `Text sa líši od misála (zhoda ${p.zhoda} %). Texty omšového poriadku sa nesmú meniť.` } : {})
	};
}

/** A place of the programme: a song of some kind, or something fixed (with `ord` it can be sung too). Places with a higher `prio` come only when there is time. */
export interface Miesto {
	miesto: string;
	nazov: string;
	cast?: Cast;
	ord?: Ord;
	rola?: Rola;
	pevne?: Omit<Polozka, 'miesto' | 'nazov' | 'preco'> & { preco?: string[] };
	prio?: number;
}
const CTIME = { druh: 'jks', id: -317, t: 'Ctíme túto Sviatosť slávnu', a: 'JKS 317' } as const;

type Pevne = NonNullable<Miesto['pevne']>;
const modlitba = (id: string): Pevne => ({ druh: 'modlitba', modlitba: id, t: VSETKY_MODLITBY[id].t, min: VSETKY_MODLITBY[id].min, ...(DESIATKY[id] ? { a: `${RUZENCE[DESIATKY[id].ruzenec].t}, ${DESIATKY[id].n}. desiatok` } : {}) });
/** A reading of the day: its words as they are read, else the same place in the Bible, else only where it is. */
function citanie(z: Zadanie, co: VyberCitania['co'], c: VyberCitania | undefined, ref = '', inak = ''): Pevne {
	if (c) return { druh: 'slovo', odkaz: odkazCitania((z.citaniaZ ?? z.den).d, c.i, z.typ === 'omsa'), ...popisCitania(c), min: MINUTY[co] };
	const o = z.biblia ? citajOdkaz(ref) : null;
	return o ? { druh: 'slovo', odkaz: odkazBiblie(pisOdkaz(o), z.typ === 'omsa'), t: ref, a: inak, min: MINUTY[co] } : { druh: 'text', t: ref || 'Podľa lekcionára', a: inak, min: MINUTY[co] };
}

/** The places of the Mass of that day, in order. */
export function miestaOmse(z: Zadanie): Miesto[] {
	const { den, texty } = z, pr = pravidla(den), l: Miesto[] = [];
	const text = (miesto: string, nazov: string, t: string, a = '') => l.push({ miesto, nazov, pevne: { druh: 'text', t, a, min: 1 } });
	// with the texts a Mass has the whole of what is read and answered, without them the songs alone
	const m = (miesto: string, nazov: string, id: string, ord?: Ord) => { if (texty) l.push({ miesto, nazov, pevne: modlitba(id), ...(ord ? { ord } : {}) }); };
	const c = texty && z.citania?.length ? naMiesta(z.citania) : {}, denCitani = z.citaniaZ ?? den, ref = denCitani.citania;
	const slovo = (miesto: 'citanie1' | 'zalm' | 'citanie2' | 'sekvencia' | 'evanjelium', nazov: string, r?: string, a = '') => l.push({ miesto, nazov, pevne: citanie(z, c[miesto]?.co ?? (miesto === 'evanjelium' || miesto === 'zalm' ? miesto : 'citanie'), c[miesto], r, a) });
	l.push({ miesto: 'vstup', nazov: 'Vstup', cast: 'vstup' });
	m('uvod', 'Úvod', pr.kyrie ? 'uvod_omse' : 'pozdrav_omse');
	if (pr.kyrie) l.push({ miesto: 'kyrie', nazov: 'Pane, zmiluj sa', ord: 'kyrie' });
	else text('kyrie', 'Pane, zmiluj sa', 'Vynecháva sa', 'namiesto úkonu kajúcnosti je popol');
	if (pr.gloria) l.push({ miesto: 'gloria', nazov: 'Glória', ord: 'gloria' });
	if (texty) slovo('citanie1', 'Prvé čítanie', ref?.c[0]);
	if (texty) slovo('zalm', 'Žalm', ref?.z, 'spieva žalmista');
	else text('zalm', 'Žalm', ref?.z || 'Podľa lekcionára', 'spieva žalmista');
	if (texty && (c.citanie2 || (!c.citanie1 && ref?.c[1]))) slovo('citanie2', 'Druhé čítanie', ref?.c[1]);
	if (texty && c.sekvencia) slovo('sekvencia', 'Sekvencia');
	else if (pr.sekvencia) text('sekvencia', 'Sekvencia', pr.sekvencia === 'povinna' ? 'Dnes je povinná' : 'Dnes je ľubovoľná', 'pred aklamáciou, z lekcionára');
	if (pr.aleluja) l.push({ miesto: 'aleluja', nazov: 'Aleluja', ord: 'aleluja' });
	else text('aleluja', 'Pred evanjeliom', 'Verš bez Aleluja', 'v pôste sa Aleluja nespieva');
	if (texty) slovo('evanjelium', 'Evanjelium', ref?.e, denCitani.evanjelium);
	if (pr.kredo && texty) m('kredo', 'Krédo', 'kredo', 'kredo');
	else if (pr.kredo) l.push({ miesto: 'kredo', nazov: 'Krédo', ord: 'kredo', pevne: { druh: 'text', t: 'Verím v Boha', a: 'modlia sa všetci', min: 1 } });
	if (texty) l.push({ miesto: 'prosby', nazov: 'Prosby', pevne: { druh: 'vlastny', t: 'Prosby veriacich', text: navrhnuteProsby('omsa', den), min: 3 } });
	l.push({ miesto: 'obetovanie', nazov: 'Obetovanie', cast: 'obetovanie' });
	m('dary', 'Nad darmi', 'dary');
	m('prefacia', 'Prefácia', 'prefacia');
	l.push({ miesto: 'svaty', nazov: 'Svätý', ord: 'svaty' });
	m('tajomstvo', 'Tajomstvo viery', 'tajomstvo');
	m('otcenas', 'Otče náš', 'otcenas_omsa', 'otcenas');
	l.push({ miesto: 'baranok', nazov: 'Baránok', ord: 'baranok' });
	m('hoden', 'Pred prijímaním', 'hoden');
	l.push(
		{ miesto: 'prijimanie', nazov: 'Prijímanie', cast: 'prijimanie' }, { miesto: 'prijimanie2', nazov: 'Prijímanie, druhá', cast: 'prijimanie' }, { miesto: 'podakovanie', nazov: 'Poďakovanie', cast: 'podakovanie' }
	);
	// on Holy Thursday the Mass ends without the blessing, with the Sacrament carried away
	if (den.id !== 'holy_thursday_v') m('rozchod', 'Požehnanie', 'zaver_omse');
	if (den.id === 'holy_thursday_v') l.push({ miesto: 'zaver', nazov: 'Prenesenie Sviatosti', pevne: { ...CTIME, min: 4, preco: ['omša sa dnes nekončí piesňou na záver'] } });
	else l.push({ miesto: 'zaver', nazov: 'Záver', cast: 'zaver' });
	return l;
}

/** The places of adoration and of evening or morning worship, cut to the length. */
export function miestaChval(z: Zadanie): Miesto[] {
	const { den } = z, velkaNoc = den.obdobie === 'velka_noc';
	const m = (miesto: string, id: string, prio = 1): Miesto => ({ miesto, nazov: 'Modlitba', prio, pevne: modlitba(id) });
	const p = (miesto: string, nazov: string, rola: Rola, prio = 1): Miesto => ({ miesto, nazov, rola, prio });
	const t = (miesto: string, nazov: string, text: string, min: number, a = '', prio = 1): Miesto => ({ miesto, nazov, prio, pevne: { druh: 'text', t: text, a, min } });
	const ticho = (miesto: string, min: number, prio = 1): Miesto => ({ miesto, nazov: 'Ticho', prio, pevne: { druh: 'ticho', t: 'Ticho', min } });
	const c = z.citania?.length ? naMiesta(z.citania) : {};
	const slovo: Miesto = { miesto: 'slovo', nazov: 'Božie slovo', prio: 1, pevne: citanie(z, 'evanjelium', c.evanjelium, den.citania?.e ?? 'Evanjelium dňa', den.evanjelium || 'text na lc.kbs.sk') };
	const zalm: Miesto = { miesto: 'zalm', nazov: 'Žalm', prio: 2, pevne: citanie(z, 'zalm', c.zalm, den.citania?.z ?? 'Žalm dňa', 'zo svätej omše') };
	const vlastny = (miesto: string, nazov: string, text: string, min: number, prio: number, t = nazov): Miesto => ({ miesto, nazov, prio, pevne: { druh: 'vlastny', t, text, min } });
	const VSETKO: Record<Exclude<Typ, 'omsa'>, Miesto[]> = {
		adoracia: [
			t('vylozenie', 'Vyloženie', 'Vyloženie Sviatosti', 2, 'kňaz alebo diakon'), p('poklona', 'Poklona', 'poklona'), m('fatima', 'fatima'), ticho('ticho1', 3),
			p('poklona2', 'Poklona', 'poklona', 2), zalm, slovo, vlastny('zamyslenie', 'Zamyslenie', navrhnuteZamyslenie, 2, 1), ticho('ticho2', 3), p('odovzdanie', 'Odovzdanie', 'odovzdanie'), m('dusa', 'dusa'), ticho('ticho3', 4, 2), { miesto: 'desiatok', nazov: 'Desiatok ruženca', prio: 3, pevne: modlitba(desiatokDna(den)) }, p('poklona3', 'Poklona', 'poklona', 4),
			vlastny('prosby', 'Prosby', navrhnuteProsby('adoracia', den), 4, 2), p('prosba', 'Prosba', 'prosba', 3), p('odovzdanie2', 'Odovzdanie', 'odovzdanie', 4), ticho('ticho4', 4, 5),
			{ miesto: 'ctime', nazov: 'Pred požehnaním', prio: 1, pevne: { ...CTIME, min: 3, preco: ['patrí pred eucharistické požehnanie'] } }, t('pozehnanie', 'Požehnanie', 'Eucharistické požehnanie', 2, 'kňaz alebo diakon; bez neho sa vynechá'),
			m('zvelebeny', 'zvelebeny'), p('maria', 'Na záver', 'maria', 3)
		],
		vecerne: [
			p('otvorenie', 'Otvorenie', 'otvorenie'), m('duch_modlitba', 'duch'), p('duch', 'K Duchu Svätému', 'duch', 2), p('chvala', 'Chvála', 'chvala'), p('chvala2', 'Chvála', 'chvala', 2), p('vdaka', 'Vďaka', 'vdaka', 3), p('chvala3', 'Chvála', 'chvala', 5),
			p('poklona', 'Poklona', 'poklona'), p('poklona2', 'Poklona', 'poklona', 3), p('poklona3', 'Poklona', 'poklona', 5), slovo, ticho('ticho1', 3), p('odovzdanie', 'Odovzdanie', 'odovzdanie'), p('odovzdanie2', 'Odovzdanie', 'odovzdanie', 5), ticho('ticho2', 3, 5),
			t('prosby', 'Prosby', 'Prosby vlastnými slovami', 4, '', 2), p('prosba', 'Prosba', 'prosba', 4), m('magnifikat', 'magnifikat'), p('maria', 'K Panne Márii', 'maria', 4),
			...(z.dlzka >= 60 ? [m('maria_modlitba', velkaNoc ? 'raduj' : 'zdravas_kralovna', 3)] : []), p('poslanie', 'Na záver', 'poslanie', 2)
		],
		ranne: [
			m('duch_modlitba', 'duch'), p('otvorenie', 'Otvorenie', 'otvorenie'), p('chvala', 'Chvála', 'chvala'), p('vdaka', 'Vďaka', 'vdaka', 2), p('chvala2', 'Chvála', 'chvala', 4), slovo, ticho('ticho1', 2), p('poklona', 'Poklona', 'poklona', 2), p('poklona2', 'Poklona', 'poklona', 5),
			t('den', 'Nový deň', 'Odovzdať deň Bohu vlastnými slovami', 3), p('odovzdanie', 'Odovzdanie', 'odovzdanie'), p('prosba', 'Prosba', 'prosba', 5), m('otcenas', 'otcenas'), m('anjel', velkaNoc ? 'raduj' : 'anjel'), p('poslanie', 'Do dňa', 'poslanie', 3)
		]
	};
	const vsetko = z.typ === 'omsa' ? [] : VSETKO[z.typ];
	const cas = (x: Miesto) => x.pevne?.min ?? (z.typ === 'adoracia' ? 5 : 4.6);
	const beru = new Set(vsetko.filter((x) => x.prio === 1));
	let spolu = [...beru].reduce((a, x) => a + cas(x), 0);
	for (let prio = 2; prio <= 5; prio++) for (const x of vsetko) if (x.prio === prio && spolu + cas(x) <= z.dlzka + 1) { beru.add(x); spolu += cas(x); }
	// what is left goes to silence, up to ten minutes at once
	let zvysok = Math.floor(z.dlzka - spolu);
	const tiche = [...beru].flatMap((x) => (x.pevne?.druh === 'ticho' ? [x.pevne] : []));
	while (zvysok > 0 && tiche.some((x) => x.min < 10)) for (const x of tiche) if (zvysok > 0 && x.min < 10) { x.min++; zvysok--; }
	for (const x of tiche) x.t = `${x.min} ${x.min < 5 ? 'minúty' : 'minút'} ticha`;
	return vsetko.filter((x) => beru.has(x));
}

export const miesta = (z: Zadanie) => (z.typ === 'omsa' ? miestaOmse(z) : miestaChval(z));
const PRAZDNE: Record<Cast, string> = { vstup: 'Vstupná pieseň', obetovanie: 'Pieseň na obetovanie', prijimanie: 'Pieseň na prijímanie', podakovanie: 'Pieseň na poďakovanie', zaver: 'Pieseň na záver' };

/** Everything that may stand at a place, best first. `pred` is the key of the song right before it. */
export function kandidati(kniha: Kniha, m: Miesto, z: Zadanie, pouzite: Set<number>, pred: string | null = null): Kandidat[] {
	if (m.cast) return kandidatiCast(kniha, m.cast, z, pouzite);
	if (m.ord) return kandidatiOrd(kniha, m.ord, z, pouzite);
	if (m.rola) return kandidatiRola(kniha, m.rola, z, pouzite, pred);
	return [];
}

/** What a person changed in a proposal. */
export interface Zmeny {
	/** the places they decided themselves */
	rucne?: ReadonlyMap<string, Polozka>;
	/** the places they left out */
	vynechane?: ReadonlySet<string>;
	/** lines they added, each after the place it names ('' is the beginning) */
	pridane?: readonly { po: string; x: Polozka }[];
	/** the song each other place showed when they made the change: it stays there as long as it may */
	navrhnute?: ReadonlyMap<string, number>;
	/** the places in the order they were put in, empty for the usual one */
	poradie?: readonly string[];
}

/** The places in the order a person gave them; one that order does not know stands after the one it usually follows. */
export function zorad(l: Miesto[], poradie: readonly string[]): Miesto[] {
	if (!poradie.length) return l;
	const out = poradie.flatMap((m) => l.find((x) => x.miesto === m) ?? []);
	for (const [i, x] of l.entries()) if (!out.includes(x)) out.splice(i ? out.indexOf(l[i - 1]) + 1 : 0, 0, x);
	return out;
}

/** Puts a programme together: every place takes its best song, around what a person changed. */
export function zostav(kniha: Kniha, z: Zadanie, { rucne = new Map(), vynechane = new Set(), pridane = [], navrhnute = new Map(), poradie = [] }: Zmeny = {}): Polozka[] {
	const kde = zorad(miesta(z), poradie);
	const out: Polozka[] = [], pouzite = new Set<number>([...rucne.values(), ...pridane.map((p) => p.x)].flatMap((r) => (r.id ? [r.id] : [])));
	// a place nobody touched keeps its song, also while it is left out, so no other place may take it
	const drzi = new Map<string, number>();
	for (const { miesto } of kde) {
		const id = navrhnute.get(miesto);
		if (id && !rucne.has(miesto) && !pouzite.has(id)) { drzi.set(miesto, id); pouzite.add(id); }
	}
	let pred: string | null = null;
	const je = new Set<string>();
	const zarad = (x: Polozka) => {
		if (je.has(x.miesto)) return;
		je.add(x.miesto);
		// in worship one song flows into the next, so it may move by a tone; a key decided before (pk) stays
		if (z.typ !== 'omsa' && x.druh === 'piesen' && x.k && x.pk === undefined && pred) {
			const k = nadviaz(pred, x.k);
			if (k && k !== x.k) x = { ...x, pk: x.k, k, preco: [...x.preco.filter((s) => !s.startsWith('nadväzuje')), `z ${x.k} do ${k}, aby nadviazala na ${pred}`] };
		}
		pred = x.druh === 'piesen' ? x.k ?? null : null;
		out.push(x);
		for (const p of pridane) if (p.po === x.miesto) zarad(p.x);
	};
	for (const p of pridane) if (!p.po) zarad(p.x);
	for (const m of kde) {
		if (vynechane.has(m.miesto)) continue;
		// what is prayed is sung when the author a person wants has it
		let spievana: Kandidat | undefined;
		const id = drzi.get(m.miesto), ine = new Set([...pouzite].filter((x) => x !== id));
		const r = rucne.get(m.miesto);
		if (r) zarad({ ...r, nazov: m.nazov });
		else if (m.pevne && !(spievana = m.ord && z.ordinar?.startsWith('a:') ? kandidatiOrd(kniha, m.ord, z, ine).find((k) => odAutora(k.p!, z)) : undefined)) zarad({ preco: [], ...m.pevne, miesto: m.miesto, nazov: m.nazov });
		else {
			if (id) pouzite.delete(id);
			const l = spievana ? [spievana] : kandidati(kniha, m, z, pouzite, pred);
			const k: Kandidat | undefined = l.find((x) => x.id === id && !(x.p && uzJe(x.p, pouzite))) ?? l[0];
			if (k) pouzite.add(k.id);
			zarad(naPolozku(m, k, m.cast ? PRAZDNE[m.cast] : m.nazov));
		}
	}
	// the place a line was added after can be gone (a shorter length, a day without it): the line stays, at the end, and
	// what was added under it stays under it
	const pridal = new Set(pridane.map((p) => p.x.miesto));
	for (const p of pridane) if (!pridal.has(p.po)) zarad(p.x);
	for (const p of pridane) zarad(p.x);
	return out;
}

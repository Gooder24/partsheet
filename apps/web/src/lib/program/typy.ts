import type { VyberCitania } from '#lib/biblia/citania.ts';
import type { Telo } from './telo.ts';

// The programme of a Mass, an adoration or an evening of worship: the shapes shared by the server, the editor and the
// pages that show it. The words are the ones the editor uses, so a label in a data file reads the same everywhere.

/** A place in worship and adoration a song fits. */
export const ROLY = { otvorenie: 'otvorenie', duch: 'k Duchu Svätému', chvala: 'chvála', vdaka: 'vďaka', poklona: 'poklona', odovzdanie: 'odovzdanie', prosba: 'prosba', maria: 'k Panne Márii', poslanie: 'poslanie' } as const;
export type Rola = keyof typeof ROLY;
/** A place in the Mass a song fits. */
export const CASTI = { vstup: 'úvod', obetovanie: 'obetovanie', prijimanie: 'prijímanie', podakovanie: 'poďakovanie', zaver: 'záver' } as const;
export type Cast = keyof typeof CASTI;
/** A part of the Ordinary: its words are the missal's. These and no others are the liturgical songs, in the order of the Mass. */
export const ORD = { kyrie: 'Pane, zmiluj sa', gloria: 'Sláva Bohu', aleluja: 'Aleluja', kredo: 'Verím v Boha', svaty: 'Svätý', otcenas: 'Otče náš', baranok: 'Baránok Boží' } as const;
export type Ord = keyof typeof ORD;
/** A song bound to a season is sung only in it. */
export const OBDOBIA = { advent: 'advent', vianoce: 'Vianoce', post: 'pôst', velka_noc: 'Veľká noc', duch: 'Turíce', cez_rok: 'cez rok' } as const;
export type Obdobie = keyof typeof OBDOBIA;
export const TEMY = {
	eucharistia: 'Eucharistia', duch: 'Duch Svätý', maria: 'Mária', kriz: 'kríž', vzkriesenie: 'vzkriesenie', narodenie: 'narodenie', prichod: 'príchod Pána',
	milosrdenstvo: 'milosrdenstvo', pokanie: 'pokánie', dovera: 'dôvera', laska: 'láska', chvala: 'chvála', vdaka: 'vďaka', poslanie: 'poslanie', povolanie: 'povolanie',
	svetlo: 'svetlo', pokoj: 'pokoj', radost: 'radosť', rodina: 'rodina', jednota: 'jednota', stvorenie: 'stvorenie', kral: 'Kristus Kráľ', pastier: 'dobrý pastier',
	svati: 'svätí', modlitba: 'modlitba', sluzba: 'služba', nadej: 'nádej', uzdravenie: 'uzdravenie', krst: 'krst', slovo: 'Božie slovo', obeta: 'obeta', tuzba: 'túžba po Bohu', detska: 'detská'
} as const;
export type Tema = keyof typeof TEMY;

/** Where a song fits, the only sorting of songs there is: the marks on a card, the filters, the two lists of the library
 *  and the proposals all come from it. A song is either liturgical (`ord`) or an ordinary one. `casti`, `temy` and `chvaly` go from the best fit to the last. */
export interface Zaradenie {
	ord: Ord | null;
	casti: Cast[];
	obdobia: Obdobie[];
	temy: Tema[];
	chvaly: Rola[];
	/** 1 very quiet to 5 very lively */
	zivost: number;
	/** fit before the Blessed Sacrament */
	adoracia: boolean;
	poznamka: string;
}
/** Whether nothing in church is a place for it: a song about anything else, for fun, or not whole. */
export const nehodiSa = (z: Zaradenie) => !z.ord && !z.casti.length && !z.chvaly.length && !z.adoracia;

// colours of docs/DESIGN.md: a mark has the colour of its group
const LITURGICKE = { name: 'Liturgické', color: '#6A3FA5' }, KEDY = { name: 'Kedy', color: '#1F57B5' }, OBDOBIE = { name: 'Obdobie', color: '#56661A' }, TEMA = { name: 'Téma', color: '#8A5A00' };
export const SKUPINY = [LITURGICKE, KEDY, OBDOBIE, TEMA];
/** Almost every song has some place in worship, so „chvály“ marks only the ones that are praise first of all. */
const CHVALY: (Rola | undefined)[] = ['otvorenie', 'chvala', 'vdaka', 'poklona'];
/** The marks a song carries: the part of the Ordinary alone, or when it is sung, its season and what it is about. The
 *  theme „chvála“ would stand beside „chvály“ and say the same, so it stays out. */
export function znacky(z: Zaradenie): { name: string; color: string; group: string }[] {
	const v = (g: { name: string; color: string }, l: string[]) => l.map((name) => ({ name, color: g.color, group: g.name }));
	if (z.ord) return v(LITURGICKE, [ORD[z.ord]]);
	return [...v(KEDY, [...z.casti.map((c) => CASTI[c]), ...(z.adoracia ? ['adorácia'] : []), ...(CHVALY.includes(z.chvaly[0]) ? ['chvály'] : [])]),
		...v(OBDOBIE, z.obdobia.map((o) => OBDOBIA[o])), ...v(TEMA, z.temy.filter((t) => t !== 'chvala').map((t) => TEMY[t]))];
}
/** The order the marks of the first two groups stand in beside the library. */
export const PORADIE = [...Object.values(ORD), ...Object.values(CASTI), 'adorácia', 'chvály', ...Object.values(OBDOBIA)] as string[];

/** Where a song fits, as its page says it: "omša (úvod, záver), advent, chvály (poklona)". */
export function kamSaHodi(z: Zaradenie): string {
	const v = (co: Record<string, string>, l: string[]) => (l.length ? ` (${l.map((x) => co[x]).join(', ')})` : '');
	const l = [z.ord ? `liturgická, ${ORD[z.ord]}` : z.casti.length ? `omša${v(CASTI, z.casti)}` : '', ...z.obdobia.map((x) => OBDOBIA[x]), z.chvaly.length ? `chvály${v(ROLY, z.chvaly)}` : '', z.adoracia ? 'adorácia' : ''];
	return l.filter(Boolean).join(', ') || 'na nič z omše ani chvál';
}
export interface Piesen extends Zaradenie {
	id: number;
	title: string;
	artist: string;
	/** in Slovak notation (H, B), null without chords */
	key: string | null;
	/** a person sorted it, not the computer */
	potvrdene: boolean;
	naKontrolu: boolean;
	/** its first line, to tell two songs of one name apart */
	zaciatok: string;
	/** "aleluja" is in its words, which Lent leaves out */
	aleluja: boolean;
	/** how much of the missal's text a part of the Ordinary has, in percent */
	zhoda?: number;
	/** the same song entered again under these ids */
	dvojniky: number[];
	sukromna?: true;
	/** this person may say where it fits */
	moja?: true;
}
/** A hymn of the Jednotný katolícky spevník: its number, title, the part of the book it is in and the feast it is for. */
export interface Jks { n: number; t: string; o: string; u: string }

export interface Den {
	d: string;
	/** an evening Mass with readings of its own: 24 December, Holy Thursday, the Easter Vigil */
	vecer?: true;
	id: string;
	nazov: string;
	stupen: string;
	farba: string;
	obdobie: Obdobie;
	rok: string;
	prikazany: boolean;
	dalsie: string[];
	/** references of the readings, of the psalm and of the Gospel; `sk` when the day has a sequence */
	citania?: { c: string[]; z: string; e: string; sk?: 1 };
	evanjelium: string;
	temy: string[];
}
export const TYPY = { omsa: 'Omša', adoracia: 'Adorácia', vecerne: 'Večerné chvály', ranne: 'Ranné chvály' } as const;
export type Typ = keyof typeof TYPY;
/** What the songs of a Mass are picked by, besides the part they are sung at and what the day forbids. */
export const PODLA = { '': 'podľa dňa', citania: 'podľa čítaní', nalada: 'podľa nálady', hudobnik: 'podľa hudobníka' } as const;
export type Podla = keyof typeof PODLA;
/** A mood: the themes it looks for, and how much livelier than usual the songs are. */
export const NALADY = {
	radostna: { t: 'radostná', temy: ['radost', 'chvala', 'vdaka'], zivost: 1 }, slavnostna: { t: 'slávnostná', temy: ['kral', 'chvala', 'vzkriesenie'], zivost: 1 },
	pokojna: { t: 'pokojná', temy: ['pokoj', 'dovera', 'eucharistia'], zivost: -1 }, kajuca: { t: 'kajúca', temy: ['pokanie', 'milosrdenstvo', 'kriz'], zivost: -1 },
	prosebna: { t: 'prosebná', temy: ['modlitba', 'nadej', 'uzdravenie', 'dovera'], zivost: 0 }
} satisfies Record<string, { t: string; temy: Tema[]; zivost: number }>;
export type Nalada = keyof typeof NALADY;
/** With the choir's songs, or with hymns of the JKS. */
export type Druh = 'mladeznicke' | 'jks';
/** The lengths worship and adoration are offered in, in minutes; a Mass has none. */
export const DLZKY: Record<Typ, number[]> = { omsa: [], adoracia: [30, 45, 60, 90], vecerne: [30, 45, 60, 90], ranne: [30, 45, 60] };

/** One line of a programme. */
export interface Polozka {
	/** its place, unique in the programme: "vstup", "chvala2" */
	miesto: string;
	nazov: string;
	/** `slovo` is a reading or a place in the Bible (`odkaz`), `vlastny` a text someone wrote (`text`) */
	druh: 'piesen' | 'jks' | 'modlitba' | 'slovo' | 'vlastny' | 'text' | 'ticho' | 'prazdne';
	/** a song's id, a hymn's number with a minus */
	id?: number;
	modlitba?: string;
	/** "b:Jn 1, 1-18" from the Bible, "c:2027-01-03:0" a reading of that day at Mass, "a:…" outside of it */
	odkaz?: string;
	text?: string;
	/** where a text is from, at the bottom right of the screen; a reading without it has its place in the Bible there, '' hides it */
	zdroj?: string;
	/** the words of `odkaz`, where they are shown */
	telo?: Telo;
	t: string;
	a?: string;
	/** the key it is played in; `pk` is the key it is written in, when the programme moves it */
	k?: string | null;
	pk?: string | null;
	/** why it was proposed */
	preco: string[];
	min: number;
	/** a person decided it */
	rucne?: true;
	naKontrolu?: true;
	/** sorted by the computer and confirmed by nobody */
	pocitac?: true;
	varovanie?: string;
	/** can be swapped for another song */
	mozno?: true;
}
export interface Zadanie {
	typ: Typ; den: Den; druh: Druh; dlzka: number; tema: string;
	/** a Mass with the readings, the prayers, the petitions and the answers of the people, not the songs alone */
	texty?: boolean;
	/** the readings of the day, once they are here */
	citania?: VyberCitania[];
	/** the day `citania` are of, when a person took those of another one */
	citaniaZ?: Den;
	/** what the readings of this Mass are about, and which of them (temyCitani) */
	temyCitani?: [Tema, string][];
	/** whether the Bible is here, which stands in for them */
	biblia?: boolean;
	podla?: Podla;
	nalada?: Nalada;
	/** another number is another proposal, just as good */
	zamiesaj?: number;
	/** which liturgical songs: '' the ones of the month, 'zive', 'pokojne', 'a:…' of one author (autoriOrd) */
	ordinar?: string;
}
/** A programme saved before: what it sang, so the next one does not repeat it and keeps the month's Ordinary. */
export interface Minuly { id: number; d: string; piesne: number[] }

export const jeKluc = <T extends object>(o: T, k: unknown): k is keyof T & string => typeof k === 'string' && Object.hasOwn(o, k);
const sklon = (n: number, jedna: string, dve: string, pat: string) => `${n} ${n === 1 ? jedna : n >= 2 && n <= 4 ? dve : pat}`;
/** What a programme holds, in a few words: "9 piesní, 2 čísla JKS". */
export function suhrn(l: Pick<Polozka, 'druh' | 'min'>[], typ: Typ): string {
	const pocet = (d: Polozka['druh']) => l.filter((x) => x.druh === d).length;
	const p = pocet('piesen'), j = pocet('jks'), m = pocet('modlitba'), c = pocet('slovo');
	return [p && sklon(p, 'pieseň', 'piesne', 'piesní'), j && sklon(j, 'číslo JKS', 'čísla JKS', 'čísel JKS'), c && sklon(c, 'čítanie', 'čítania', 'čítaní'), m && sklon(m, 'modlitba', 'modlitby', 'modlitieb'),
		typ !== 'omsa' && `${l.reduce((a, x) => a + x.min, 0)} minút`].filter(Boolean).join(', ');
}

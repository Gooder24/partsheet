// The programme of a Mass, an adoration or an evening of worship: the shapes shared by the server, the editor and the
// pages that show it. The words are the ones the editor uses, so a label in a data file reads the same everywhere.

/** A place in worship and adoration a song fits. */
export const ROLY = { otvorenie: 'otvorenie', duch: 'k Duchu Svätému', chvala: 'chvála', vdaka: 'vďaka', poklona: 'poklona', odovzdanie: 'odovzdanie', prosba: 'prosba', maria: 'k Panne Márii', poslanie: 'poslanie' } as const;
export type Rola = keyof typeof ROLY;
/** A place in the Mass a song fits. */
export const CASTI = { vstup: 'vstup', obetovanie: 'obetovanie', prijimanie: 'prijímanie', podakovanie: 'poďakovanie', zaver: 'záver' } as const;
export type Cast = keyof typeof CASTI;
/** A part of the Ordinary: its words are the missal's. */
export const ORD = { kyrie: 'Pane, zmiluj sa', gloria: 'Glória', aleluja: 'Aleluja', kredo: 'Krédo', svaty: 'Svätý', otcenas: 'Otče náš', baranok: 'Baránok' } as const;
export type Ord = keyof typeof ORD;
/** A song bound to a season is sung only in it. */
export const OBDOBIA = { advent: 'advent', vianoce: 'Vianoce', post: 'pôst', velka_noc: 'Veľká noc', duch: 'Turíce', cez_rok: 'cez rok' } as const;
export type Obdobie = keyof typeof OBDOBIA;
export const TEMY = {
	eucharistia: 'Eucharistia', duch: 'Duch Svätý', maria: 'Mária', kriz: 'kríž', vzkriesenie: 'vzkriesenie', narodenie: 'narodenie', prichod: 'príchod Pána',
	milosrdenstvo: 'milosrdenstvo', pokanie: 'pokánie', dovera: 'dôvera', laska: 'láska', chvala: 'chvála', vdaka: 'vďaka', poslanie: 'poslanie', povolanie: 'povolanie',
	svetlo: 'svetlo', pokoj: 'pokoj', radost: 'radosť', rodina: 'rodina', jednota: 'jednota', stvorenie: 'stvorenie', kral: 'Kristus Kráľ', pastier: 'dobrý pastier',
	svati: 'svätí', modlitba: 'modlitba', sluzba: 'služba', nadej: 'nádej', uzdravenie: 'uzdravenie', krst: 'krst', slovo: 'Božie slovo', obeta: 'obeta', tuzba: 'túžba po Bohu'
} as const;
export type Tema = keyof typeof TEMY;

/** Where a song fits. `casti`, `temy` and `chvaly` go from the best fit to the last. */
export interface Zaradenie {
	ord: Ord | null;
	casti: Cast[];
	obdobia: Obdobie[];
	temy: Tema[];
	chvaly: Rola[];
	/** 1 very quiet to 5 very lively */
	zivost: number;
	/** fit for Mass */
	omsa: boolean;
	/** fit before the Blessed Sacrament */
	adoracia: boolean;
	/** a liturgical song, for a Mass with liturgical ones */
	liturgicka: boolean;
	poznamka: string;
}
/** Where a song fits, as its page says it: "omša (vstup, záver), advent, chvály (poklona)". */
export function kamSaHodi(z: Zaradenie): string {
	const v = (co: Record<string, string>, l: string[]) => (l.length ? ` (${l.map((x) => co[x]).join(', ')})` : '');
	const l = [z.ord ? `časť omše ${ORD[z.ord]}` : z.omsa && z.casti.length ? `omša${v(CASTI, z.casti)}` : '', ...z.obdobia.map((x) => OBDOBIA[x]), z.chvaly.length ? `chvály${v(ROLY, z.chvaly)}` : '', z.adoracia ? 'adorácia' : ''];
	return l.filter(Boolean).join(', ') || 'zatiaľ na nič z omše ani chvál';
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
export type Druh = 'mladeznicke' | 'liturgicke';
/** The lengths worship and adoration are offered in, in minutes; a Mass has none. */
export const DLZKY: Record<Typ, number[]> = { omsa: [], adoracia: [30, 45, 60, 90], vecerne: [30, 45, 60, 90], ranne: [30, 45, 60] };

/** One line of a programme. */
export interface Polozka {
	/** its place, unique in the programme: "vstup", "chvala2" */
	miesto: string;
	nazov: string;
	druh: 'piesen' | 'jks' | 'modlitba' | 'text' | 'ticho' | 'prazdne';
	/** a song's id, a hymn's number with a minus */
	id?: number;
	modlitba?: string;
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
export interface Zadanie { typ: Typ; den: Den; druh: Druh; dlzka: number; tema: string }
/** A programme saved before: what it sang, so the next one does not repeat it and keeps the month's Ordinary. */
export interface Minuly { id: number; d: string; piesne: number[] }

export const jeKluc = <T extends object>(o: T, k: unknown): k is keyof T & string => typeof k === 'string' && Object.hasOwn(o, k);
export const sklon = (n: number, jedna: string, dve: string, pat: string) => `${n} ${n === 1 ? jedna : n >= 2 && n <= 4 ? dve : pat}`;
/** What a programme holds, in a few words: "9 piesní, 2 čísla JKS". */
export function suhrn(l: Pick<Polozka, 'druh' | 'min'>[], typ: Typ): string {
	const pocet = (d: Polozka['druh']) => l.filter((x) => x.druh === d).length;
	const p = pocet('piesen'), j = pocet('jks'), m = pocet('modlitba');
	return [p && sklon(p, 'pieseň', 'piesne', 'piesní'), j && sklon(j, 'číslo JKS', 'čísla JKS', 'čísel JKS'), m && sklon(m, 'modlitba', 'modlitby', 'modlitieb'),
		typ !== 'omsa' && `${l.reduce((a, x) => a + x.min, 0)} minút`].filter(Boolean).join(', ');
}

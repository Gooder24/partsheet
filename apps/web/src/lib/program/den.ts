import { TYPY, type Den, type Obdobie, type Typ } from './typy.ts';

/** Text for comparing: without diacritics, lower case, only letters, digits and dots. */
export const bez = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9. ]+/g, ' ').replace(/\s+/g, ' ').trim();

const DNI = ['nedeľa', 'pondelok', 'utorok', 'streda', 'štvrtok', 'piatok', 'sobota'];
const vTyzdni = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay();
export const denTyzdna = (d: string) => DNI[vTyzdni(d)];
/** "20. 12. 2026" */
export const datum = (d: string) => { const [r, m, n] = d.split('-').map(Number); return `${n}. ${m}. ${r}`; };
export const plusDni = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
/** When a programme is: a Mass on the eve of a Sunday has the texts of the next day (`den`), but it is the evening before. */
export const denSlavenia = (x: { den: string; predvecer?: boolean }) => (x.predvecer ? plusDni(x.den.slice(0, 10), -1) : x.den.slice(0, 10));
/** "sobota 2. 1. 2027 o 18:00" */
export const kedyJe = (d: string, cas = '') => `${denTyzdna(d)} ${datum(d)}${cas ? ` o ${cas.replace(/^0/, '')}` : ''}`;
/** The hour someone typed: "18", "18:30", "8.30" or "830"; null while it is not one. */
export function citajCas(s: string): string | null {
	const t = s.trim(), m = /^(\d{1,2})(?: ?[:.,h]? ?(\d\d))?$/.exec(t), h = Number(m?.[1]), min = Number(m?.[2] ?? 0);
	return !t ? '' : m && h < 24 && min < 60 ? `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}` : null;
}
/** From this hour on a Mass on Saturday or on the eve of a holy day has the texts of the next day. */
const VECER = '16:00';
/** Whose texts a Mass of that date has at that time: its own, those of its evening, or on an eve those of the next day (`predvecer`). */
export function textyNa(dni: readonly Den[], d: string, cas: string): { den: Den; predvecer: boolean } | null {
	const den = dni.find((x) => x.d === d && !x.vecer), vecer = dni.find((x) => x.d === d && x.vecer), zajtra = dni.find((x) => x.d === plusDni(d, 1) && !x.vecer);
	if (!den) return vecer ? { den: vecer, predvecer: false } : null;
	if (cas < VECER) return { den, predvecer: false };
	if (vecer) return { den: vecer, predvecer: false };
	// a great feast on Saturday (Christmas) stays till the night, unless a Sunday of Advent, Lent or Easter comes
	const nedela = vTyzdni(d) === 6 && !(den.stupen === 'SOLEMNITY' && !['advent', 'post', 'velka_noc'].includes(zajtra?.obdobie ?? ''));
	return zajtra && (nedela || (zajtra.prikazany && den.stupen !== 'SUNDAY')) ? { den: zajtra, predvecer: true } : { den, predvecer: false };
}
/** The day on the bishops' calendar, with the whole readings. */
export const kbs = (d: string) => `https://lc.kbs.sk/?den=${d.replaceAll('-', '')}`;
/** One day can have two Masses with texts of their own: the key tells the evening one apart. */
export const klucDna = (x: { d: string; vecer?: boolean }) => (x.vecer ? `${x.d}v` : x.d);

/** The name a programme has until someone gives it another: the day for a Mass, the kind and the date for the rest. */
export const menoDna = (typ: Typ, x: Den) => (typ === 'omsa' ? x.nazov : `${TYPY[typ]}, ${datum(x.d)}`).slice(0, 120);
/** The liturgical colour of the day as it is drawn. */
export const FARBY: Record<string, string> = { fialová: '#6A3FA5', biela: '#FFFFFF', červená: '#C62F28', zelená: '#1E8449', ružová: '#E58FB0' };
const V_OBDOBI: Record<Obdobie, string> = { advent: 'advent', vianoce: 'vianočné obdobie', post: 'pôstne obdobie', velka_noc: 'veľkonočné obdobie', duch: 'Turíce', cez_rok: 'cezročné obdobie' };
/** "nedeľa 20. 12. 2026 · advent · rok B · farba fialová" */
export const oDni = (x: Den, cas = '') => [kedyJe(x.d, cas), V_OBDOBI[x.obdobie], `rok ${x.rok}`, x.farba && `farba ${x.farba}`, x.prikazany && 'prikázaný sviatok'].filter(Boolean).join(' · ');

/** "adventná", said of a song that belongs to the season */
export const PIESEN_OBDOBIA: Record<Obdobie, string> = { advent: 'adventná', vianoce: 'vianočná', post: 'pôstna', velka_noc: 'veľkonočná', duch: 'o Duchu Svätom', cez_rok: 'cezročná' };

export interface Pravidla { omsa: boolean; gloria: boolean; kredo: boolean; aleluja: boolean; kyrie: boolean; sekvencia: '' | 'povinna' | 'lubovolna'; maria: boolean; svati: boolean; nastroje: string }

/** What the Mass of the day has and has not (General Instruction of the Roman Missal 53, 62, 64, 68, 313). */
export function pravidla(x: Den): Pravidla {
	const post = x.obdobie === 'post', slavnost = x.stupen === 'SOLEMNITY', sviatok = x.stupen === 'FEAST';
	// a feast can fall on a Sunday (the Holy Family, the Baptism of the Lord) and the Creed stays; All Souls takes
	// the Sunday's place without its Glória and Creed
	const nedela = vTyzdni(x.d) === 0 && !x.vecer && x.id !== 'commemoration_of_all_the_faithful_departed';
	const oktava = /^easter_(mon|tues|wednes|thurs|fri|satur)day$/.test(x.id), vianocna = x.id.startsWith('christmas_octave_day');
	return {
		omsa: !['friday_of_the_passion_of_the_lord', 'holy_saturday', 'holy_saturday_v'].includes(x.id),
		gloria: slavnost || sviatok || vianocna || (nedela && x.obdobie !== 'advent' && !post) || x.id === 'holy_thursday',
		kredo: (nedela || slavnost) && !oktava && x.id !== 'holy_thursday_v',
		aleluja: !post,
		kyrie: x.id !== 'ash_wednesday',
		sekvencia: ['easter_sunday', 'pentecost_sunday'].includes(x.id) ? 'povinna' : x.citania?.sk ? 'lubovolna' : '',
		maria: x.temy.includes('maria'),
		svati: x.temy.includes('svati'),
		nastroje: x.obdobie === 'advent' ? 'Nástroje umiernene.' : post && !slavnost && !sviatok && x.id !== 'lent_4_sunday' ? 'Nástroje len na podporu spevu.' : ''
	};
}

// the names people use, next to the official one; written as bez() leaves them
const INAK: Record<string, string[]> = {
	pentecost_sunday: ['turice'],
	epiphany_of_the_lord: ['tri krale', 'traja krali', 'troch kralov'],
	stephen_the_first_martyr: ['druhy sviatok vianocny'],
	presentation_of_the_lord: ['hromnice'],
	most_holy_body_and_blood_of_christ: ['bozie telo'],
	easter_sunday: ['velka noc', 'velkonocna nedela'],
	nativity_of_the_lord: ['vianoce'],
	advent_december_24_v: ['polnocna', 'stedry vecer', 'stedry den'],
	palm_sunday_of_the_passion_of_the_lord: ['kvetna nedela'],
	holy_thursday_v: ['zeleny stvrtok'],
	holy_saturday_v: ['vigilia'],
	friday_of_the_passion_of_the_lord: ['velky piatok'],
	ash_wednesday: ['popolec'],
	commemoration_of_all_the_faithful_departed: ['dusicky'],
	most_sacred_heart_of_jesus: ['bozske srdce'],
	our_lord_jesus_christ_king_of_the_universe: ['krista krala', 'kristus kral'],
	mary_mother_of_god: ['novy rok'],
	advent_3_sunday: ['gaudete'],
	lent_4_sunday: ['laetare'],
	divine_mercy_sunday: ['bozie milosrdenstvo', 'nedela bozieho milosrdenstva'],
	our_lady_of_sorrows: ['sedembolestna', 'patronka slovenska'],
	easter_time_4_sunday: ['dobry pastier'],
	immaculate_conception_of_the_blessed_virgin_mary: ['neposkvrnene pocatie'],
	all_saints: ['vsetkych svatych'],
	baptism_of_the_lord: ['krst pana', 'krst krista pana'],
	christmas_octave_day_7: ['silvester'],
	michael_gabriel_and_raphael_archangels: ['archanjeli'],
	holy_innocents_martyrs: ['mladenci', 'neviniatka'],
	easter_monday: ['velkonocny pondelok'],
	most_holy_trinity: ['trojica'],
	cyril_constantine_the_philosopher_monk_and_methodius_michael_of_thessaloniki_bishop: ['cyril a metod']
};

const MESIACE = [['januar', 'januara'], ['februar', 'februara'], ['marec', 'marca'], ['april', 'aprila'], ['maj', 'maja'], ['jun', 'juna'], ['jul', 'jula'], ['august', 'augusta'], ['september', 'septembra'], ['oktober', 'oktobra'], ['november', 'novembra'], ['december', 'decembra']];
const PORADIE: Record<string, string> = { prva: '1.', druha: '2.', tretia: '3.', stvrta: '4.', piata: '5.', siesta: '6.', siedma: '7.' };
const POCET: Record<string, number> = { dva: 2, tri: 3, styri: 4, pat: 5 };
// cases differ (Sedembolestná, Sedembolestnej), so a word counts by its stem
const kmen = (w: string) => (w.length > 5 ? w.slice(0, Math.max(5, w.length - 2)) : w.length > 3 ? w.slice(0, -1) : w);

/** `mimo`: a real date the calendar at hand does not reach. */
export interface Najdene { dni: Den[]; mimo?: string }

/** The date someone wrote as a date ("20. 12.", "20. decembra 2027", "o týždeň", "v nedeľu"): null when it is none,
 *  '' for one that does not exist (31. 2.). Without a year it is the nearest one to come. */
export function precitajDatum(t: string, dnes: string): string | null {
	const slovo = { dnes: 0, zajtra: 1, pozajtra: 2 }[t];
	if (slovo !== undefined) return plusDni(dnes, slovo);
	const o = /^o (\d+|dva|tri|styri|pat)? ?(tyzd\w+|dni|den)$/.exec(t);
	if (o) return plusDni(dnes, (o[1] ? Number(o[1]) || POCET[o[1]] : 1) * (o[2].startsWith('tyz') ? 7 : 1));
	// "o rok" is not a day anyone means
	if (t.startsWith('o ')) return '';
	// "sobota", "v piatok", "budúca nedeľa": the nearest one, today included; "budúca" a week later
	const w = /^(v |vo |na )?(najbliz\w+ |tat?o |tento |tuto |tu |buduc\w+ )?(nedel|pondel|utor|stred|stvrt|piat|sobot)(a|u|ok|ky|y)?( rano| doobeda| poobede| vecer)?$/.exec(t);
	if (w) {
		const kedy = (['nedel', 'pondel', 'utor', 'stred', 'stvrt', 'piat', 'sobot'].indexOf(w[3]) - vTyzdni(dnes) + 7) % 7;
		return plusDni(dnes, kedy + (w[2]?.startsWith('buduc') ? 7 : 0));
	}
	const iso = /^(\d{4})-(\d\d?)-(\d\d?)$/.exec(t.replace(/ /g, '-'));
	const cislom = /^(\d{1,2})\. ?(\d{1,2})\.? ?(\d{4})?$/.exec(t);
	const slovom = /^(\d{1,2})\.? ([a-z]+) ?(\d{4})?$/.exec(t);
	const mesiac = slovom ? MESIACE.findIndex((m) => m.includes(slovom[2])) + 1 : 0;
	const [rok, mes, den] = iso ? [iso[1], iso[2], iso[3]].map(Number) : cislom ? [cislom[3] ?? 0, cislom[2], cislom[1]].map(Number) : slovom && mesiac ? [Number(slovom[3] ?? 0), mesiac, Number(slovom[1])] : [0, 0, 0];
	if (!den || !mes) return null;
	const v = (r: number) => `${r}-${String(mes).padStart(2, '0')}-${String(den).padStart(2, '0')}`;
	const r0 = Number(dnes.slice(0, 4)), d = rok ? v(rok) : v(r0) >= dnes ? v(r0) : v(r0 + 1);
	const x = new Date(`${d}T12:00:00Z`);
	return Number.isNaN(+x) || x.getUTCDate() !== den ? '' : d;
}

/** Days for what a person typed: a date or a feast ("Turíce", "piata pôstna nedeľa", "na Troch kráľov"), best first. */
export function najdiDen(q: string, dni: Den[], dnes: string): Najdene {
	const t = bez(q).replace(/\. ?/g, '. ').trim();
	if (!t) return { dni: [] };
	const d = precitajDatum(t, dnes);
	if (d === '') return { dni: [] };
	if (d) {
		const l = dni.filter((x) => x.d === d);
		if (!l.length) return { dni: [], mimo: d };
		// the evening Mass first on the two days people mean it
		return { dni: d.endsWith('-12-24') || l[0].id === 'holy_thursday' ? l.reverse() : l };
	}
	// the year may follow a feast: "Turíce 2027"
	const rok = / (20\d\d)$/.exec(t)?.[1];
	const s = t.replace(/ 20\d\d$/, '').replace(/^(sviatok|slavnost|omsa na|na) /, '').replace(/\bcez rok\b/, 'cezrocnom');
	const jedno = !s.includes(' ');
	const slova = s.split(' ').map((w) => PORADIE[w] ?? w).filter((w) => jedno || !['svateho', 'svatej', 'svatych', 'sv.', 'sv', 'panny', 'pana', 'a', 'v', 'o'].includes(w));
	// Peter, Pavol, Marek: the name of the day says Petra, Pavla, Marka
	const jeV = (meno: string, w: string) => meno.includes(` ${kmen(w)}`) || meno.includes(` ${w.replace(/[eo]([bcdfghjklmnprstvz])$/, '$1')}`);
	// the names people use come in any case: "na Veľkú noc", "Troch kráľov"
	const rovnake = (a: string[], b: string[]) => a.length === b.length && a.every((w, i) => b[i].startsWith(kmen(w)) || w.startsWith(kmen(b[i])));
	const inak = Object.entries(INAK).filter(([, mena]) => mena.some((m) => m.startsWith(s) || s.startsWith(m) || rovnake(m.split(' '), s.split(' ')))).map(([id]) => id);
	const bodov = (x: Den) => {
		if (inak.includes(x.id)) return 100;
		const meno = ` ${bez(x.nazov)} `, hodnost = ({ SOLEMNITY: 20, SUNDAY: 15, FEAST: 10 }[x.stupen] ?? 0) - meno.length / 10;
		if (meno.trim() === s) return 100;
		if (!jedno && meno.includes(` ${s} `)) return 75 + hodnost;
		if (!slova.length) return 0;
		if (slova.every((w) => jeV(meno, w))) return 50 + hodnost;
		return x.dalsie.some((m) => slova.every((w) => jeV(` ${bez(m)} `, w))) ? 30 : 0;
	};
	const l = dni.filter((x) => x.d >= dnes && (!rok || x.d.startsWith(rok))).map((x) => ({ x, b: bodov(x) })).filter((r) => r.b > 0)
		.sort((a, b) => b.b - a.b || a.x.d.localeCompare(b.x.d));
	// "nedeľa Dobrého pastiera", "nedeľa Zoslania Ducha Svätého": the name alone says it
	if (!l.length && /^nedel[aue] /.test(s)) return najdiDen(s.replace(/^nedel[aue] /, ''), dni, dnes);
	return { dni: l.filter((r) => r.b >= l[0].b - 13).slice(0, 6).map((r) => r.x) };
}

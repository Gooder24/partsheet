import type { Den, Obdobie, Typ } from './typy.ts';

// First drafts of the texts a community writes itself: the petitions and the reflection. They are ours, not from a book,
// made to be changed for the day; the petitions of a Mass are for the priest to approve (General Instruction 69-71).
export interface Predloha { t: string; text: string }
const ODPOVED = 'R.: Prosíme ťa, vyslyš nás.';
const prosby = (uvod: string, l: string[], zaver: string) => [`K.: ${uvod}`, ...l.map((x) => `K.: ${x}\n${ODPOVED}`), `K.: ${zaver}\nR.: Amen.`].join('\n\n');
const ZAKLAD = {
	cirkev: 'Za Cirkev, pápeža, nášho biskupa a kňazov: Pane, veď ich svojím Duchom a daj im silu ohlasovať evanjelium.',
	svet: 'Za pokoj vo svete a za tých, čo spravujú našu krajinu: Pane, daj im múdrosť hľadať dobro všetkých.',
	chori: 'Za chorých, osamelých a za všetkých, ktorí trpia: Pane, buď im nablízku a posilni ich.',
	my: 'Za nás, čo sme tu zhromaždení: Pane, daj, aby sme žili to, čo sme dnes počuli.',
	zosnuli: 'Za našich zosnulých: Pane, prijmi ich do svetla svojej tváre.'
};
const OBDOBIE: Record<Obdobie, [string, string]> = {
	advent: ['Bratia a sestry, čakáme na príchod Pána. S dôverou mu predložme svoje prosby.', 'Za rodiny, ktoré sa pripravujú na Vianoce: Pane, pomôž im odpustiť si a otvoriť ti dvere.'],
	vianoce: ['Bratia a sestry, Boží Syn sa stal jedným z nás. S radosťou predložme Otcovi svoje prosby.', 'Za deti a za všetky rodiny: Pane, nech v nich prebýva láska a pokoj Svätej rodiny.'],
	post: ['Bratia a sestry, Boh je milosrdný a volá nás k sebe. S dôverou ho prosme.', 'Za tých, čo sa vzdialili od teba: Pane, daj im odvahu vrátiť sa a zakúsiť tvoje odpustenie.'],
	velka_noc: ['Bratia a sestry, Kristus vstal z mŕtvych a prihovára sa za nás. Predložme Otcovi svoje prosby.', 'Za novopokrstených a za všetkých, čo hľadajú vieru: Pane, daj im radosť zo stretnutia so Vzkrieseným.'],
	duch: ['Bratia a sestry, Otec dáva Ducha Svätého tým, čo ho prosia. S dôverou k nemu volajme.', 'Za birmovancov a mladých: Pane, naplň ich darmi svojho Ducha.'],
	cez_rok: ['Bratia a sestry, nebeský Otec vie, čo potrebujeme. S dôverou mu predložme svoje prosby.', 'Za mladých a za tých, čo hľadajú svoju cestu: Pane, ukáž im, k čomu ich pozývaš.']
};
const MENA: Record<Obdobie, string> = { advent: 'Advent', vianoce: 'Vianoce', post: 'Pôst', velka_noc: 'Veľká noc', duch: 'Turíce', cez_rok: 'Cez rok' };
const omsa = (o: Obdobie): Predloha => ({ t: `Omša, ${MENA[o]}`, text: prosby(OBDOBIE[o][0], [ZAKLAD.cirkev, ZAKLAD.svet, OBDOBIE[o][1], ZAKLAD.chori, ZAKLAD.my, ZAKLAD.zosnuli], 'Dobrotivý Otče, vypočuj prosby svojho ľudu. Skrze Krista, nášho Pána.') });
const adoracia: Predloha = { t: 'Adorácia', text: prosby('Pane Ježišu, si tu s nami v Oltárnej sviatosti. S dôverou ti predkladáme svoje prosby.', [
	'Za kňazov a za nové povolania: Pane, daj svojej Cirkvi pastierov podľa svojho srdca.', 'Za naše rodiny: Pane, uzdrav, čo je v nich zranené, a nauč nás odpúšťať.',
	'Za chorých a unavených: Pane, ty voláš k sebe všetkých, čo sa namáhajú. Daj im odpočinúť.', 'Za tých, čo v teba neveria alebo na teba zabudli: Pane, daj sa im nájsť.',
	'Za naše spoločenstvo: Pane, zjednoť nás okolo seba a pošli nás slúžiť.'], 'Pane Ježišu, zostaň s nami. Lebo ty žiješ a kraľuješ na veky vekov.') };
export const PROSBY: Predloha[] = [...(Object.keys(OBDOBIE) as Obdobie[]).map(omsa), adoracia];
export const ZAMYSLENIA: Predloha[] = [
	{ t: 'Otázky k evanjeliu', text: 'Ktoré slovo z evanjelia vo mne zostalo?\n\nČo mi ním Ježiš hovorí práve dnes?\n\nČo mu na to chcem odpovedať?' },
	{ t: 'Byť s Ježišom', text: 'Ježiš je tu. Díva sa na mňa s láskou.\n\nZa čo mu dnes chcem poďakovať?\n\nČo ma ťaží a chcem mu to odovzdať?\n\nKoho mu chcem priniesť v modlitbe?' },
	{ t: 'Spytovanie srdca', text: 'Kde mi bol dnes Boh blízko?\n\nČo dnes nebolo z lásky?\n\nPane, daj mi nové srdce.' }
];
/** The draft a programme starts with. */
export const navrhnuteProsby = (typ: Typ, den: Den) => (typ === 'omsa' ? PROSBY[Object.keys(OBDOBIE).indexOf(den.obdobie)] : adoracia).text;
export const navrhnuteZamyslenie = ZAMYSLENIA[0].text;

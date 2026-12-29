import { textSteps, type Step } from '#lib/slides.ts';
import type { Den } from './typy.ts';
import { krok, kroky, ocisluj, teloTextu, zalom } from './telo.ts';
import { MODLITBY, type Modlitba } from './modlitby.ts';

// The twenty decades of the rosary. In Premietanie and in saved programmes a decade is a prayer: its number goes on from
// 100 (modlitby.ts), its id says the rosary and the mystery: "r_bolestny_3".
export const RUZENCE = {
	radostny: { t: 'Radostný ruženec', tajomstva: ['ktorého si, Panna, z Ducha Svätého počala', 'ktorého si, Panna, pri návšteve Alžbety v živote nosila', 'ktorého si, Panna, v Betleheme porodila', 'ktorého si, Panna, v chráme obetovala', 'ktorého si, Panna, v chráme našla'] },
	svetla: { t: 'Ruženec svetla', tajomstva: ['ktorý bol pokrstený v Jordáne', 'ktorý zjavil seba samého na svadbe v Káne', 'ktorý ohlasoval Božie kráľovstvo a pokánie', 'ktorý sa premenil na vrchu Tábor', 'ktorý ustanovil Oltárnu sviatosť'] },
	bolestny: { t: 'Bolestný ruženec', tajomstva: ['ktorý sa pre nás krvou potil', 'ktorý bol pre nás bičovaný', 'ktorý bol pre nás tŕním korunovaný', 'ktorý pre nás kríž niesol', 'ktorý bol pre nás ukrižovaný'] },
	slavnostny: { t: 'Slávnostný ruženec', tajomstva: ['ktorý slávne vstal z mŕtvych', 'ktorý slávne vystúpil do neba', 'ktorý nám zoslal Ducha Svätého', 'ktorý ťa, Panna, vzal do neba', 'ktorý ťa, Panna, v nebi korunoval'] }
} as const;
export type Ruzenec = keyof typeof RUZENCE;

/** Which rosary is prayed on a day of the week (Sunday first); Thursday before the Blessed Sacrament is the mysteries of light. */
const TYZDEN: Ruzenec[] = ['slavnostny', 'radostny', 'bolestny', 'slavnostny', 'svetla', 'bolestny', 'radostny'];
export const ruzenecDna = (d: string): Ruzenec => TYZDEN[new Date(`${d}T12:00:00Z`).getUTCDay()];

export interface Desiatok extends Modlitba { ruzenec: Ruzenec; n: number; tajomstvo: string }
const velke = (s: string) => s[0].toUpperCase() + s.slice(1);
export const DESIATKY: Record<string, Desiatok> = Object.fromEntries((Object.keys(RUZENCE) as Ruzenec[]).flatMap((r, i) => RUZENCE[r].tajomstva.map((tajomstvo, j) => [`r_${r}_${j + 1}`, {
	cislo: 101 + i * 5 + j, t: velke(tajomstvo), min: 4, zdroj: 'hrabusice.fara.sk, Ruženec', ruzenec: r, n: j + 1, tajomstvo,
	text: `${RUZENCE[r].t}, ${j + 1}. desiatok

Otče náš, 10-krát Zdravas’, Mária:

…a požehnaný je plod života tvojho, Ježiš, ${tajomstvo}.

Sláva Otcu a Ó, Ježišu, odpusť nám naše hriechy`
}])));

/** Every prayer a programme can hold, the decades among them. */
export const VSETKY_MODLITBY: Record<string, Modlitba> = { ...MODLITBY, ...DESIATKY };
/** The slides of a prayer: a decade bead by bead, the Mass with who says what, the others four lines at once. */
export function krokyModlitby(id: string): Step[] {
	const d = DESIATKY[id], m = MODLITBY[id];
	return d ? krokyDesiatku(d) : m.omsa ? kroky(m.t, teloTextu(m.text)) : textSteps('Modlitba', m.text);
}

/** The decade proposed for a day: its rosary, another mystery every day. */
export const desiatokDna = (den: Pick<Den, 'd'>) => `r_${ruzenecDna(den.d)}_${(Math.floor(Date.parse(den.d) / 864e5) % 5) + 1}`;
export const celyRuzenec = (r: Ruzenec) => RUZENCE[r].tajomstva.map((_, j) => `r_${r}_${j + 1}`);

const text = (label: string, l: string[], lud?: number[]) => ({ ...krok(label, l.map((x) => ({ l: x }))), ...(lud ? { lud } : {}) });
/** A decade as it is prayed: one press for each bead, with the mystery and how many of the ten are behind. */
export function krokyDesiatku(x: Desiatok): Step[] {
	const tajomstvo = zalom(`${x.tajomstvo}.`, 34);
	return ocisluj([
		{ ...krok('Tajomstvo', [{ l: `${RUZENCE[x.ruzenec].t}, ${x.n}. desiatok` }, ...zalom(`${velke(x.tajomstvo)}.`, 34).map((l) => ({ l, kto: 'l' as const }))]) },
		text('Otče náš', ['Otče náš, ktorý si na nebesiach,', 'posväť sa meno tvoje,', 'príď kráľovstvo tvoje,', 'buď vôľa tvoja ako v nebi, tak i na zemi.']),
		text('Otče náš', ['Chlieb náš každodenný daj nám dnes', 'a odpusť nám naše viny,', 'ako i my odpúšťame svojim vinníkom,', 'a neuveď nás do pokušenia,', 'ale zbav nás Zlého. Amen.']),
		...Array.from({ length: 10 }, (_, i) => ({
			...text('Zdravas', ['…a požehnaný je plod života tvojho, Ježiš,', ...tajomstvo, 'Svätá Mária, Matka Božia, pros za nás…'], tajomstvo.map((_, k) => k + 1)), pocet: [i + 1, 10] as [number, number]
		})),
		text('Sláva', ['Sláva Otcu i Synu i Duchu Svätému,', 'ako bolo na počiatku, tak nech je', 'i teraz i vždycky i na veky vekov. Amen.']),
		text('Ó, Ježišu', ['Ó, Ježišu, odpusť nám naše hriechy,', 'zachráň nás od pekelného ohňa', 'a priveď do neba všetky duše,', 'najmä tie, ktoré najviac potrebujú', 'tvoje milosrdenstvo.'])
	]);
}

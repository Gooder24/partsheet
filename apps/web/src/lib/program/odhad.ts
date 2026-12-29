import type { Cast, Obdobie, Ord, Rola, Tema, Zaradenie } from './typy.ts';

// Where a song fits, guessed from its words, tags and tempo. A song nobody has sorted (added after the 433 in
// lib/server/zaradenie.json) is proposed by this guess until a person corrects it on its page.

const pismena = (t: string) => t.normalize('NFD').toLowerCase().replace(/[^a-z]/g, '');
// pieces of five letters, so a word broken into syllables in an imported song still counts
const kusky = (t: string) => { const l = pismena(t); return new Set(Array.from({ length: Math.max(0, l.length - 4) }, (_, i) => l.slice(i, i + 5))); };

/** The words of the Ordinary in the Slovak missal, which a sung setting may not change. */
const MISAL: Partial<Record<Ord, string>> = {
	gloria: 'Sláva Bohu na výsostiach a na zemi pokoj ľuďom dobrej vôle. Chválime ťa, velebíme ťa, klaniame sa ti, oslavujeme ťa, vzdávame ti vďaky, lebo veľká je sláva tvoja, Pane Bože, Kráľ nebeský, Boh Otec všemohúci. Pane Ježišu Kriste, ty jednorodený Syn, Pán a Boh, Baránok Boží, Syn Otca: Ty snímaš hriechy sveta, zmiluj sa nad nami. Ty snímaš hriechy sveta, prijmi našu úpenlivú prosbu. Ty sedíš po pravici Otca, zmiluj sa nad nami. Veď len ty si Svätý, len ty si Pán, len ty si Najvyšší, Ježišu Kriste, s Duchom Svätým v sláve Boha Otca. Amen.',
	svaty: 'Svätý, svätý, svätý Pán Boh všetkých svetov. Plné sú nebesia i zem tvojej slávy. Hosana na výsostiach. Požehnaný, ktorý prichádza v mene Pánovom. Hosana na výsostiach.',
	baranok: 'Baránok Boží, ty snímaš hriechy sveta, zmiluj sa nad nami. Baránok Boží, ty snímaš hriechy sveta, daruj nám pokoj.',
	otcenas: 'Otče náš, ktorý si na nebesiach, posväť sa meno tvoje, príď kráľovstvo tvoje, buď vôľa tvoja ako v nebi, tak i na zemi. Chlieb náš každodenný daj nám dnes a odpusť nám naše viny, ako i my odpúšťame svojim vinníkom, a neuveď nás do pokušenia, ale zbav nás zlého.'
};
const MISAL_KUSKY = Object.fromEntries(Object.entries(MISAL).map(([k, t]) => [k, kusky(t)])) as Partial<Record<Ord, Set<string>>>;

/** How much of the missal's text a setting has, in percent; undefined for a part without a fixed text here. */
export function zhodaSMisalom(ord: Ord | null, text: string): number | undefined {
	const m = ord && MISAL_KUSKY[ord];
	if (!m) return undefined;
	const x = kusky(text);
	return Math.round((100 * [...m].filter((p) => x.has(p)).length) / m.size);
}

/** What a longer text (a reading) is about, the themes its words name most. */
export function temyTextu(text: string): Tema[] {
	const t = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]+/g, ' ');
	return TEMY_SLOVA.map(([k, re]) => [k, (t.match(new RegExp(re, 'g'))?.length ?? 0) * (BEZNE[k] ?? 1)] as const).filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k]) => k);
}

/** Whether the words have "aleluja", in any spelling. */
export const maAleluja = (text: string) => /al+el+u[ij]/.test(pismena(text));

const TEMY_SLOVA: [Tema, RegExp][] = [
	['maria', /mari[ae]|matk|madon|panna|panno|zdravas/], ['eucharistia', /chlieb|chleb|hosti|eucharist|oltar|telo a krv|vino|sviatost/], ['duch', /duch[ua]? svat|duchu|svaty duch|pridi duch/],
	['kriz', /kriz|golgot|ran[yach]+ tvoj|trpel|tvoja krv/], ['vzkriesenie', /vzkries|vstal|z mrtvych|prazdny hrob|zije nas/], ['narodenie', /betlehem|narodil|jaslick|jezisko|dietatk|pastieri/],
	['milosrdenstvo', /milosrd|zmiluj|odpust/], ['pokanie', /hriech|vin[yu] moj|kaj[ae]m|obrat ma/], ['dovera', /dover|neboj|spolieh|v tvojich rukach|opor|skal/], ['laska', /lask|milujes|milujem/],
	['vdaka', /dakuj|vdak/], ['poslanie', /posli|chod|ohlasuj|svedk|do sveta/], ['svetlo', /svetl|ziar|svieti/], ['pokoj', /pokoj/], ['radost', /radost|raduj|vesel|tancuj/], ['stvorenie', /stvoril|stvorit|hviezd|hory|more/],
	['kral', /kral|panuj|korun/], ['pastier', /pastier|ovc/], ['nadej', /nadej/], ['uzdravenie', /uzdrav|uzdrov/], ['slovo', /tvoje slovo|slovo tvoje|slovo bozie/], ['obeta', /prinas|obet|dary|odovzdav/], ['tuzba', /tuzi|tuzb|smad|hladam/],
	['chvala', /chval|velebi|spievaj|oslavuj|haleluja|aleluja|hosana/]
];
// words that stand in songs about anything count less
const BEZNE: Partial<Record<Tema, number>> = { laska: 0.6, chvala: 0.7, kral: 0.7, radost: 0.7, svetlo: 0.7, stvorenie: 0.6, milosrdenstvo: 0.7 };
// Where songs of a theme are sung, most often first, counted on the 433 sorted songs.
const TEMA_KDE: Partial<Record<Tema, { casti: Cast[]; rola: Rola }>> = {
	radost: { casti: ['vstup'], rola: 'otvorenie' }, chvala: { casti: ['vstup'], rola: 'chvala' }, kral: { casti: ['vstup'], rola: 'chvala' }, stvorenie: { casti: ['vstup'], rola: 'chvala' }, vzkriesenie: { casti: ['vstup', 'zaver'], rola: 'chvala' },
	narodenie: { casti: ['vstup'], rola: 'poklona' }, svetlo: { casti: ['vstup'], rola: 'chvala' }, duch: { casti: ['vstup', 'prijimanie'], rola: 'duch' }, uzdravenie: { casti: ['vstup'], rola: 'prosba' }, pokanie: { casti: ['vstup'], rola: 'prosba' }, slovo: { casti: ['vstup'], rola: 'chvala' },
	obeta: { casti: ['obetovanie', 'prijimanie'], rola: 'odovzdanie' }, eucharistia: { casti: ['prijimanie', 'obetovanie'], rola: 'poklona' }, laska: { casti: ['prijimanie', 'vstup'], rola: 'chvala' }, tuzba: { casti: ['prijimanie', 'vstup'], rola: 'odovzdanie' }, kriz: { casti: ['prijimanie', 'zaver'], rola: 'odovzdanie' }, pastier: { casti: ['prijimanie'], rola: 'odovzdanie' },
	vdaka: { casti: ['podakovanie', 'zaver'], rola: 'vdaka' }, poslanie: { casti: ['zaver'], rola: 'poslanie' }, maria: { casti: ['zaver'], rola: 'maria' }, dovera: { casti: ['zaver', 'prijimanie'], rola: 'odovzdanie' }, nadej: { casti: ['zaver', 'prijimanie'], rola: 'chvala' }, milosrdenstvo: { casti: ['zaver', 'vstup'], rola: 'prosba' }, pokoj: { casti: ['zaver'], rola: 'poklona' }
};
// a tag is a person's word, so it counts as much as the main theme
const ZNACKA_KDE: Record<string, Cast> = { úvod: 'vstup', obetovanie: 'obetovanie', prijímanie: 'prijimanie', záver: 'zaver', vianočná: 'vstup', ranná: 'vstup' };

/** The best of these by points: the first, and others almost as good. */
function najlepsie<T extends string>(body: Map<T, number>, kolko: number): T[] {
	const l = [...body].filter(([, b]) => b > 0).sort((a, b) => b[1] - a[1]);
	return l.filter(([, b]) => b >= l[0][1] - 1).slice(0, kolko).map(([k]) => k);
}

/** A song as the database has it: its tags and the beats a minute of its notes. */
export interface NaOdhad { title: string; artist: string | null; lyrics: string; tags: string[]; tempo: number | null }

export function odhad(s: NaOdhad): Zaradenie {
	const text = `${s.title} ${s.lyrics}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]+/g, ' '), dlzka = pismena(s.lyrics).length;
	const nazov = ` ${s.title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]+/g, ' ')} `, je = (t: string) => s.tags.includes(t);
	const detska = je('detská') || je('ukazovačka'), worship = je('happyworship') || je('chválová');
	// a setting of the Ordinary has the missal's words and little more
	let ord: Ord | null = null;
	for (const o of ['gloria', 'otcenas', 'svaty', 'baranok'] as const) if (!ord && (zhodaSMisalom(o, s.lyrics) ?? 0) >= 60 && dlzka < 3.2 * pismena(MISAL[o]!).length) ord = o;
	// or its name, when the words are another translation or only the cue
	const PODLA_NAZVU: [Ord, RegExp, RegExp, number][] = [['kyrie', /^ (kyrie|pane zmiluj sa) /, /./, 260], ['svaty', /^ (svaty|sanctus) /, /hosan/, 600], ['baranok', /^ (baranok( bozi)?|agnus dei) /, /zmiluj|miserere/, 400]];
	for (const [o, n, t, d] of PODLA_NAZVU) if (!ord && n.test(nazov) && t.test(text) && dlzka < d) ord = o;
	const aleluj = pismena(s.lyrics).match(/al+el+u[ij]a?/g)?.length ?? 0;
	if (!ord && /^ al+el+u[ij]a /.test(nazov) && aleluj * 8 >= dlzka * 0.5) ord = 'aleluja';

	// the themes its words name most
	const kolko = TEMY_SLOVA.map(([t, re]) => [t, ((text.match(new RegExp(re, 'g'))?.length ?? 0) + (re.test(nazov) ? 3 : 0)) * (BEZNE[t] ?? 1)] as const).filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1]);
	const temy = kolko.slice(0, detska ? 2 : 3).map(([t]) => t);
	if (detska) temy.push('detska');
	const obdobia: Obdobie[] = [];
	if (je('vianočná') || je('božie dieťa') || /betlehem.*(jasl|narod|pastier)|jaslick/.test(text)) obdobia.push('vianoce');
	else if (je('adventná') || je('adventné')) obdobia.push('advent');
	else if (je('veľká noc') || /vstal z mrtvych|z mrtvych vstal|vzkrieseny je/.test(text)) obdobia.push('velka_noc');
	else if (je('pôstna') || je('krížová cesta')) obdobia.push('post');
	const zivost = s.tempo ? (s.tempo < 70 ? 2 : s.tempo <= 95 ? 3 : s.tempo <= 120 ? 4 : 5) : detska || temy[0] === 'radost' ? 4 : je('pokojná') || je('kľudná') ? 2 : 3;

	const casti = new Map<Cast, number>(), roly = new Map<Rola, number>();
	const plus = <T,>(m: Map<T, number>, k: T, b: number) => m.set(k, (m.get(k) ?? 0) + b);
	temy.forEach((t, i) => {
		const kde = TEMA_KDE[t];
		kde?.casti.forEach((c, j) => plus(casti, c, 3 - i - 1.5 * j));
		if (kde) plus(roly, kde.rola, 3 - i);
	});
	for (const t of s.tags) if (ZNACKA_KDE[t]) plus(casti, ZNACKA_KDE[t], 3);
	if (zivost >= 4) { plus(casti, 'vstup', 1.5); plus(casti, 'zaver', 1); plus(roly, 'chvala', 1); }
	else if (zivost <= 2) { plus(casti, 'prijimanie', 1); plus(roly, 'poklona', 1); }
	if (worship) plus(roly, 'chvala', 1);
	const chvaly = ord || detska ? [] : najlepsie(roly, 2);
	return {
		ord, casti: ord || detska ? [] : najlepsie(casti, 2), obdobia, temy: ord ? [] : temy, chvaly, zivost,
		adoracia: !ord && !detska && zivost <= 3 && chvaly.some((r) => r === 'poklona' || r === 'odovzdanie' || r === 'prosba'),
		poznamka: ''
	};
}

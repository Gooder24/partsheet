// The books of the Bible in the order of the Catholic Bible: the mark Slovak liturgical books write, and the name. A book
// is stored by its place in this list (1 to 73), so the list never changes its order.
export interface Kniha { cislo: number; zn: string; nazov: string; zalm?: true; evanjelium?: true }
const ZOZNAM = `Gn Genezis|Ex Exodus|Lv Levitikus|Nm Numeri|Dt Deuteronómium|Joz Jozue|Sdc Kniha Sudcov|Rút Rút|1Sam Prvá kniha Samuelova|2Sam Druhá kniha Samuelova|1Kr Prvá kniha kráľov|2Kr Druhá kniha kráľov
1Krn Prvá kniha kroník|2Krn Druhá kniha kroník|Ezd Kniha Ezdrášova|Neh Kniha Nehemiášova|Tob Tobiáš|Jdt Judita|Est Ester|Jób Jób|Ž Žalm|Prís Kniha prísloví|Kaz Kazateľ|Pies Pieseň piesní|Múd Kniha múdrosti|Sir Sirachovec
Iz Izaiáš|Jer Jeremiáš|Nár Náreky|Bar Baruch|Ez Ezechiel|Dan Daniel|Oz Ozeáš|Joel Joel|Am Amos|Abd Abdiáš|Jon Jonáš|Mich Micheáš|Nah Nahum|Hab Habakuk|Sof Sofoniáš|Ag Aggeus|Zach Zachariáš|Mal Malachiáš|1Mach Prvá kniha Machabejcov|2Mach Druhá kniha Machabejcov
Mt Evanjelium podľa Matúša|Mk Evanjelium podľa Marka|Lk Evanjelium podľa Lukáša|Jn Evanjelium podľa Jána|Sk Skutky apoštolov|Rim List Rimanom|1Kor Prvý list Korinťanom|2Kor Druhý list Korinťanom|Gal List Galaťanom|Ef List Efezanom|Flp List Filipanom|Kol List Kolosanom
1Sol Prvý list Solúnčanom|2Sol Druhý list Solúnčanom|1Tim Prvý list Timotejovi|2Tim Druhý list Timotejovi|Tít List Títovi|Flm List Filemonovi|Hebr List Hebrejom|Jak Jakubov list|1Pt Prvý Petrov list|2Pt Druhý Petrov list|1Jn Prvý Jánov list|2Jn Druhý Jánov list|3Jn Tretí Jánov list|Júd Júdov list|Zjv Zjavenie apoštola Jána`;
export const KNIHY: Kniha[] = ZOZNAM.split(/[|\n]/).map((r, i) => {
	const [zn, ...nazov] = r.split(' ');
	return { cislo: i + 1, zn: zn.replace(/^(\d)/, '$1 '), nazov: nazov.join(' '), ...(zn === 'Ž' ? { zalm: true as const } : {}), ...(['Mt', 'Mk', 'Lk', 'Jn'].includes(zn) ? { evanjelium: true as const } : {}) };
});

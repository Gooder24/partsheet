// The prayers a programme can hold, with their whole text. Each says where its wording is from.
// `cislo` stands for the prayer in Premietanie and in saved programmes: a new prayer takes the next one, none is reused.
// Lines that start with "K.:" are said by the priest, "R.:" by the people (telo.ts); `omsa` is a part of the Mass.
export interface Modlitba { cislo: number; t: string; min: number; zdroj: string; text: string; omsa?: true }
const MISAL = 'Rímsky misál, slovenský preklad záväzný od 1. 1. 2022';
export const MODLITBY: Record<string, Modlitba> = {
	duch: { cislo: 1, t: 'Príď, Duchu Svätý', min: 1, zdroj: 'modlitba.sk/vzyvanie-ducha-svateho', text: `Príď, Duchu Svätý, naplň srdcia svojich veriacich
a zapáľ v nás oheň svojej lásky.
Zošli svojho Ducha a všetko bude stvorené.
A obnovíš tvárnosť zeme.

Modlime sa.
Večný Bože, ty osvecuješ srdcia veriacich svetlom Ducha Svätého;
daj, prosíme, aby sme v tomto Duchu poznávali, čo je správne,
a vždy sa radovali z jeho útechy a posily.
Skrze Krista, nášho Pána. Amen.` },
	fatima: { cislo: 2, t: 'Modlitba anjela z Fatimy', min: 1, zdroj: 'modlitba.sk/frantisek-marto-kontemplativny-chlapec', text: `Ó, môj Bože, verím v teba, klaniam sa ti,
dúfam v teba a milujem ťa.
Prosím o odpustenie pre tých, ktorí neveria v teba,
neklaňajú sa ti, nedúfajú v teba a nemilujú ťa.` },
	dusa: { cislo: 3, t: 'Duša Kristova', min: 1, zdroj: 'sk.wikipedia.org, heslo Duša Kristova', text: `Duša Kristova, posväť ma.
Telo Kristovo, spas ma.
Krv Kristova, opoj ma.
Voda z boku Kristovho, obmy ma.
Umučenie Kristovo, posilni ma.
Ó, dobrý Ježišu, vyslyš ma.
Do svojich svätých rán skry ma.
Nedaj mi odlúčiť sa od teba.
Pred zlým nepriateľom chráň ma.
V hodinu mojej smrti povolaj ma.
A daj mi prísť k tebe,
aby som ťa s tvojimi svätými chválil na veky vekov. Amen.` },
	zvelebeny: { cislo: 4, t: 'Nech je zvelebený Boh', min: 1, zdroj: 'modlitba.sk/adoracia-1-piatok (skrátené; celé je v JKS 327)', text: `Nech je zvelebený Boh.
Nech je zvelebené jeho sväté meno.
Nech je zvelebený Ježiš Kristus, pravý Boh a pravý človek.
Nech je zvelebené meno Ježišovo.
Nech je zvelebené jeho najsvätejšie Srdce.
Nech je zvelebená jeho predrahá Krv.
Nech je zvelebený Ježiš v Najsvätejšej Sviatosti Oltárnej.
Nech je zvelebený Boh vo svojich anjeloch a svätých. Amen.` },
	magnifikat: { cislo: 5, t: 'Magnifikat', min: 2, zdroj: 'sk.wikisource.org, Magnifikat (Lk 1, 46–55)', text: `Velebí moja duša Pána
a môj duch jasá v Bohu, mojom Spasiteľovi,
lebo zhliadol na poníženosť svojej služobnice.
Hľa, od tejto chvíle blahoslaviť ma budú všetky pokolenia,
lebo veľké veci mi urobil ten, ktorý je mocný,
a sväté je jeho meno
a jeho milosrdenstvo z pokolenia na pokolenie
s tými, čo sa ho boja.
Ukázal silu svojho ramena,
rozptýlil tých, čo v srdci pyšne zmýšľajú.
Mocnárov zosadil z trónov
a povýšil ponížených.
Hladných nakŕmil dobrotami
a bohatých prepustil naprázdno.
Ujal sa Izraela, svojho služobníka,
lebo pamätá na svoje milosrdenstvo,
ako sľúbil našim otcom,
Abrahámovi a jeho potomstvu naveky.` },
	anjel: { cislo: 6, t: 'Anjel Pána', min: 2, zdroj: 'sk.wikisource.org, Anjel Pána', text: `Anjel Pána zvestoval Panne Márii
a ona počala z Ducha Svätého.
Zdravas’, Mária…
Hľa, služobnica Pána.
Nech sa mi stane podľa tvojho slova.
Zdravas’, Mária…
A Slovo sa telom stalo
a prebývalo medzi nami.
Zdravas’, Mária…
Oroduj za nás, svätá Božia Rodička,
aby sme sa stali hodni Kristových prisľúbení.

Modlime sa.
Bože, z anjelovho zvestovania vieme, že tvoj Syn Ježiš Kristus sa stal človekom;
prosíme ťa, vlej nám do duše svoju milosť,
aby nás jeho umučenie a kríž priviedli k slávnemu vzkrieseniu.
Skrze Krista, nášho Pána. Amen.` },
	raduj: { cislo: 7, t: 'Raduj sa, nebies Kráľovná', min: 1, zdroj: 'modlitba.sk/raduj-sa-nebies-kralovna', text: `Raduj sa, nebies Kráľovná, aleluja.
Lebo koho si nosila, aleluja,
z mŕtvych vstal, jak predpovedal, aleluja.
Pros, aby nás k sebe prijal, aleluja.
Raduj sa a veseľ sa, Panna Mária, aleluja.
Lebo Pán naozaj vstal z mŕtvych, aleluja.

Modlime sa.
Bože, ty si zmŕtvychvstaním tvojho Syna, nášho Pána Ježiša Krista, potešil celý svet;
prosíme ťa, daj, aby sme na príhovor jeho Rodičky Panny Márie
dosiahli radosti večného života.
Skrze Krista, nášho Pána. Amen.` },
	otcenas: { cislo: 8, t: 'Otče náš', min: 1, zdroj: 'sk.wikisource.org podľa JKS, s. 6', text: `Otče náš, ktorý si na nebesiach,
posväť sa meno tvoje,
príď kráľovstvo tvoje,
buď vôľa tvoja ako v nebi, tak i na zemi.
Chlieb náš každodenný daj nám dnes
a odpusť nám naše viny,
ako i my odpúšťame svojim vinníkom,
a neuveď nás do pokušenia,
ale zbav nás Zlého. Amen.` },
	ochrana: { cislo: 9, t: 'Pod tvoju ochranu', min: 1, zdroj: 'sk.wikipedia.org, heslo Pod tvoju ochranu', text: `Pod tvoju ochranu sa utiekame, svätá Božia Rodička,
neodvracaj zrak od našich prosieb,
pomôž nám v núdzi a z každého nebezpečenstva nás vysloboď,
ty Panna slávna a požehnaná. Amen.` },
	zdravas_kralovna: { cislo: 10, t: 'Zdravas’, Kráľovná', min: 1, zdroj: 'modlitba.sk/zdravas-kralovna-matka-milosrdenstva', text: `Zdravas’, Kráľovná, matka milosrdenstva;
život náš i sladkosť a nádej naša, zdravas’.
K tebe voláme, hriešni synovia Evy,
v tomto sĺz údolí stenajúci, plačúci.
A preto teda, Orodovnica naša,
obráť k nám tie svoje premilosrdné oči.
A nám Ježiša, ktorý je požehnaný plod života tvojho,
tam vo večnosti ukáž.
Ó, milostivá, a nad všetky pobožná,
ó, presladká Panna, Matka Božia Mária.` },
	uvod_omse: { cislo: 11, omsa: true, t: 'Začiatok omše a Vyznávam', min: 2, zdroj: MISAL, text: `K.: V mene Otca i Syna i Ducha Svätého.
R.: Amen.
K.: Milosť nášho Pána Ježiša Krista a láska Boha Otca i spoločenstvo Ducha Svätého nech je s vami všetkými.
R.: I s duchom tvojím.

R.: Vyznávam všemohúcemu Bohu
R.: i vám, bratia a sestry, že som veľa zhrešil
R.: myšlienkami, slovami, skutkami
R.: a zanedbávaním dobrého.
R.: Moja vina, moja vina, moja preveľká vina.

R.: Preto prosím blahoslavenú Máriu, vždy Pannu,
R.: všetkých anjelov a svätých,
R.: i vás, bratia a sestry,
R.: modlite sa za mňa k Pánu Bohu nášmu.

K.: Nech sa nad nami zmiluje všemohúci Boh, nech nám hriechy odpustí a privedie nás do večného života.
R.: Amen.` },
	pozdrav_omse: { cislo: 12, omsa: true, t: 'Začiatok omše', min: 1, zdroj: MISAL, text: `K.: V mene Otca i Syna i Ducha Svätého.
R.: Amen.
K.: Milosť nášho Pána Ježiša Krista a láska Boha Otca i spoločenstvo Ducha Svätého nech je s vami všetkými.
R.: I s duchom tvojím.` },
	kredo: { cislo: 13, omsa: true, t: 'Verím v jedného Boha', min: 2, zdroj: MISAL, text: `Verím v jedného Boha, Otca všemohúceho,
Stvoriteľa neba i zeme,
sveta viditeľného i neviditeľného.

Verím v jedného Pána Ježiša Krista,
jednorodeného Syna Božieho,
zrodeného z Otca pred všetkými vekmi;
Boha z Boha, Svetlo zo Svetla,
pravého Boha z Boha pravého,
splodeného, nie stvoreného,
jednej podstaty s Otcom.
Skrze neho bolo všetko stvorené.
On pre nás ľudí a pre našu spásu
zostúpil z nebies.

A mocou Ducha Svätého vzal si telo
z Márie Panny a stal sa človekom.

Za nás bol aj ukrižovaný
za vlády Poncia Piláta,
bol umučený a pochovaný,
ale tretieho dňa vstal z mŕtvych
podľa Svätého písma.
A vystúpil do neba,
sedí po pravici Otca.
A zasa príde v sláve
súdiť živých i mŕtvych
a jeho kráľovstvu nebude konca.

Verím v Ducha Svätého,
Pána a Oživovateľa,
ktorý vychádza z Otca i Syna.
Jemu sa zároveň vzdáva tá istá poklona
a sláva ako Otcovi a Synovi.
On hovoril ústami prorokov.

Verím v jednu, svätú,
katolícku, apoštolskú Cirkev.
Vyznávam jeden krst na odpustenie hriechov
a očakávam vzkriesenie mŕtvych
a život budúceho veku. Amen.` },
	kredo_apostolske: { cislo: 14, omsa: true, t: 'Verím v Boha (apoštolské)', min: 1, zdroj: MISAL, text: `Verím v Boha, Otca všemohúceho,
Stvoriteľa neba i zeme,
i v Ježiša Krista,
jeho jediného Syna, nášho Pána,
ktorý sa počal z Ducha Svätého,
narodil sa z Márie Panny,
trpel za vlády Poncia Piláta,
bol ukrižovaný, umrel a bol pochovaný;
zostúpil k zosnulým,
tretieho dňa vstal z mŕtvych,
vystúpil na nebesia,
sedí po pravici Boha Otca všemohúceho.
Odtiaľ príde súdiť živých i mŕtvych.

Verím v Ducha Svätého,
v svätú Cirkev katolícku,
v spoločenstvo svätých,
v odpustenie hriechov,
vo vzkriesenie tela
a v život večný. Amen.` },
	dary: { cislo: 15, omsa: true, t: 'Nech Pán prijme obetu', min: 1, zdroj: MISAL, text: `K.: Modlite sa, bratia a sestry, aby sa moja i vaša obeta zaľúbila všemohúcemu Bohu Otcovi.

R.: Nech Pán prijme obetu z tvojich rúk
R.: na chválu a slávu svojho mena,
R.: na úžitok nám i celej svätej Cirkvi.` },
	prefacia: { cislo: 16, omsa: true, t: 'Pred prefáciou', min: 1, zdroj: MISAL, text: `K.: Pán s vami.
R.: I s duchom tvojím.
K.: Hore srdcia.
R.: Máme ich u Pána.
K.: Vzdávajme vďaky Pánovi, nášmu Bohu.
R.: Je to dôstojné a správne.` },
	tajomstvo: { cislo: 17, omsa: true, t: 'Smrť tvoju, Pane, zvestujeme', min: 1, zdroj: MISAL, text: `K.: Hľa, tajomstvo viery.

R.: Smrť tvoju, Pane, zvestujeme
R.: a tvoje zmŕtvychvstanie vyznávame,
R.: kým neprídeš v sláve.` },
	tajomstvo2: { cislo: 18, omsa: true, t: 'Pane, keď jeme tento chlieb', min: 1, zdroj: MISAL, text: `K.: Vyznajme tajomstvo viery.

R.: Pane, keď jeme tento chlieb
R.: a pijeme z tohto kalicha,
R.: zvestujeme tvoju smrť, kým neprídeš v sláve.` },
	tajomstvo3: { cislo: 19, omsa: true, t: 'Spasiteľ sveta, zachráň nás', min: 1, zdroj: MISAL, text: `K.: Veľké je tajomstvo viery.

R.: Spasiteľ sveta, zachráň nás,
R.: veď ty si nás vykúpil
R.: svojím krížom a zmŕtvychvstaním.` },
	otcenas_omsa: { cislo: 20, omsa: true, t: 'Otče náš a znak pokoja', min: 2, zdroj: MISAL, text: `K.: Na príkaz nášho Spasiteľa a podľa jeho božského učenia osmeľujeme sa povedať:

R.: Otče náš, ktorý si na nebesiach,
R.: posväť sa meno tvoje,
R.: príď kráľovstvo tvoje,
R.: buď vôľa tvoja ako v nebi, tak i na zemi.

R.: Chlieb náš každodenný daj nám dnes
R.: a odpusť nám naše viny,
R.: ako i my odpúšťame svojim vinníkom,
R.: a neuveď nás do pokušenia,
R.: ale zbav nás zlého.

R.: Lebo tvoje je kráľovstvo
R.: a moc i sláva naveky.

K.: Pokoj Pánov nech je vždy s vami.
R.: I s duchom tvojím.
K.: Dajte si znak pokoja.
R.: Pokoj a bratská láska nech je medzi nami.` },
	hoden: { cislo: 21, omsa: true, t: 'Pane, nie som hoden', min: 1, zdroj: MISAL, text: `K.: Hľa, Baránok Boží, ktorý sníma hriechy sveta. Blažení tí, čo sú pozvaní na hostinu Baránkovu.

R.: Pane, nie som hoden,
R.: aby si vošiel pod moju strechu,
R.: ale povedz iba slovo
R.: a duša mi ozdravie.` },
	zaver_omse: { cislo: 22, omsa: true, t: 'Požehnanie', min: 1, zdroj: MISAL, text: `K.: Pán s vami.
R.: I s duchom tvojím.
K.: Nech vás žehná všemohúci Boh, Otec i Syn i Duch Svätý.
R.: Amen.
K.: Choďte v mene Božom.
R.: Bohu vďaka.` }
};

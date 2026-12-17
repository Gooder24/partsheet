// The prayers a programme can hold, with their whole text. Each says where its wording is from.
// `cislo` stands for the prayer in Premietanie and in saved programmes: a new prayer takes the next one, none is reused.
export interface Modlitba { cislo: number; t: string; min: number; zdroj: string; text: string }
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
ó, presladká Panna, Matka Božia Mária.` }
};
export const modlitbaCislo = (cislo: number): Modlitba | undefined => Object.values(MODLITBY).find((m) => m.cislo === cislo);

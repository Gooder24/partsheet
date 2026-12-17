// node postav.ts <romcal.json> [first day]: puts the calendar together for the app, apps/web/src/lib/server/kalendar.json.
// Days and ranks are romcal's; names, colours and reading references of Sundays and feasts are the bishops' (citania.json),
// what the Gospel is about and the themes songs are picked by are ours (evanjelia.txt).
import fs from 'node:fs';
import path from 'node:path';
import { hlavne, type RomcalDen } from './spolocne.ts';

const here = import.meta.dirname;
const [calFile, od = '2026-11-29'] = process.argv.slice(2);
const cal = Object.entries(JSON.parse(fs.readFileSync(calFile, 'utf8')) as Record<string, RomcalDen[]>).filter(([d]) => d >= od).sort((a, b) => a[0].localeCompare(b[0]));
type Slavenie = { n: string; f: string | null; refs: [string, string][] };
const kbs = JSON.parse(fs.readFileSync(path.join(here, 'citania.json'), 'utf8')) as Record<string, { d: string; l: Slavenie[] }>;
const evanjelia = new Map(fs.readFileSync(path.join(here, 'evanjelia.txt'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => {
	const [id, rok, o, t] = l.split('|');
	return [rok ? `${id}|${rok}` : id, { o, t: t.split(',') }];
}));

// Where romcal gives another day than the bishops' calendar (read on lc.kbs.sk on 17. 12. 2026; every feast that moves or
// falls on a Sunday up to 2037 was compared): what the day really is.
const OPRAVY: Record<string, string> = {
	'2028-06-24': 'nativity_of_john_the_baptist', '2030-06-29': 'peter_and_paul_apostles', '2033-06-23': 'nativity_of_john_the_baptist',
	'2031-11-02': 'commemoration_of_all_the_faithful_departed', '2036-11-02': 'commemoration_of_all_the_faithful_departed'
};
for (const [d, l] of cal) {
	if (!OPRAVY[d]) continue;
	const vzor = cal.flatMap(([, x]) => x).find((x) => x.id === OPRAVY[d])!;
	l.splice(0, l.length, { ...vzor, y: l[0].y, s: l[0].s });
}

const FARBA: Record<string, string> = { PURPLE: 'fialová', WHITE: 'biela', RED: 'červená', GREEN: 'zelená', ROSE: 'ružová', GOLD: 'biela', BLACK: 'fialová' };
const OBDOBIE: Record<string, string> = { ADVENT: 'advent', CHRISTMAS_TIME: 'vianoce', LENT: 'post', PASCHAL_TRIDUUM: 'post', EASTER_TIME: 'velka_noc', ORDINARY_TIME: 'cez_rok' };
const prikazany = (n: string) => n.startsWith('PRIKÁZANÁ SLÁVNOSŤ');
function meno(n: string) {
	n = n.replace(/PRIKÁZANÁ SLÁVNOSŤ:\s*/, '').replace(/^Večer\s+/, '').replace(/\[.*?\]/, '').replace(/\(Pôst a zdrž.*/, '').replace(/^Slávnosť\s+/, '').replace(/\((slávnosť|sviatok|spomienka)[^)]*\)/, '').replace(/\s+/g, ' ').trim();
	return n[0].toUpperCase() + n.slice(1);
}
const jeEvanjelium = (a: string) => /[Ee]vanjeli|Pašie|Umučen/.test(a), jeZalm = (a: string) => /žalm/i.test(a), jeSekvencia = (a: string) => /Sekvencia/.test(a);
/** The first reading, the psalm, the second reading and the Gospel; the page also lists shorter forms and alternatives. */
function citania(refs: [string, string][]) {
	const prve = refs.findIndex(([a]) => !jeEvanjelium(a) && !jeZalm(a) && !jeSekvencia(a));
	// before the first reading stands only the Gospel of the Palm Sunday procession
	const l = refs.slice(Math.max(prve, 0)), z = l.findIndex(([a]) => jeZalm(a));
	// a reading with a psalm right after it is another choice of the first one
	const druhe = l.findIndex(([a], i) => i > z && !jeEvanjelium(a) && !jeZalm(a) && !jeSekvencia(a) && !(l[i + 1] && jeZalm(l[i + 1][0])));
	return { c: [l[0]?.[1], z >= 0 && druhe > 0 ? l[druhe][1] : undefined].filter((x) => x !== undefined), z: l[z]?.[1] ?? '', e: l.find(([a]) => jeEvanjelium(a))?.[1] ?? '', ...(l.some(([a]) => jeSekvencia(a)) ? { sk: 1 } : {}) };
}

const slavenia: Record<string, { n: string; r: string; f: string; p?: 1 }> = {};
const oEvanjeliu: Record<string, object> = {};
const dni: Record<string, string> = {};
const VECER: Record<string, string> = { holy_thursday: 'holy_thursday_v', holy_saturday: 'holy_saturday_v' };
const narodenie = kbs.nativity_of_the_lord.l[0].refs, omsaVoDne = narodenie.findIndex(([, b]) => b.startsWith('Iz 52'));
const MENA: Record<string, string> = { cyril_constantine_the_philosopher_monk_and_methodius_michael_of_thessaloniki_bishop: 'Svätých Cyrila a Metoda, vierozvestov', friday_of_the_passion_of_the_lord: 'Veľký piatok', holy_thursday: 'Zelený štvrtok, omša svätenia olejov', holy_saturday_v: 'Veľkonočná vigília', advent_december_24_v: 'Narodenie Pána, polnočná omša' };
const DNI = ['Nedeľa', 'Pondelok', 'Utorok', 'Streda', 'Štvrtok', 'Piatok', 'Sobota'];

function zapis(id: string, rok: string, rank: string, farba: string, romcal: string, k: Slavenie | undefined) {
	if (slavenia[id]?.n === undefined) slavenia[id] = { n: MENA[id] ?? (k ? meno(k.n) : romcal), r: rank, f: k?.f ? k.f.toLowerCase() : farba, ...(k && prikazany(k.n) ? { p: 1 as const } : {}) };
	const kluc = evanjelia.has(`${id}|${rok}`) || (k && kbs[`${id}|${rok}`]) ? `${id}|${rok}` : id, e = evanjelia.get(`${id}|${rok}`) ?? evanjelia.get(id);
	if ((k?.refs.length || e) && !oEvanjeliu[kluc]) oEvanjeliu[kluc] = { ...(k?.refs.length ? citania(k.refs) : {}), ...(e ?? {}) };
}

for (const [d, l] of cal) {
	const m = hlavne(l), rok = m.y.at(-1)!, k = kbs[`${m.id}|${rok}`] ?? kbs[m.id];
	const obd = m.id === 'easter_sunday' ? 'velka_noc' : OBDOBIE[m.s[0]];
	if (!obd || (!FARBA[m.c[0]] && m.id !== 'holy_saturday')) throw new Error(`${d} ${m.id}: ${m.s} ${m.c}`);
	// the last days before Christmas are named by the Sunday before them, and that changes from year to year
	const dec = /^advent_december_(\d+)$/.exec(m.id);
	let vlastne = '';
	if (dec && +dec[1] < 24) {
		const wd = new Date(`${d}T12:00:00Z`).getUTCDay(), stvrta = 24 - new Date(`${d.slice(0, 4)}-12-24T12:00:00Z`).getUTCDay();
		vlastne = `${DNI[wd]} po ${+dec[1] > stvrta ? 4 : 3}. adventnej nedeli`;
	}
	const kn = m.id === 'nativity_of_the_lord' ? { ...k.l[0], refs: narodenie.slice(omsaVoDne) } : k?.l[0];
	zapis(m.id, rok, m.r, FARBA[m.c[0]] ?? '', m.n, kn); // Holy Saturday has no Mass and so no colour
	const dalsie = l.filter((x) => x !== m && x.id !== 'thursday_of_the_lords_supper').slice(0, 2);
	for (const x of dalsie) zapis(x.id, rok, x.r, FARBA[x.c[0]], x.n, undefined);
	// id|year|season|other names|its own name|its own colour, the empty ends left out
	const farba = FARBA[m.c[0]] !== slavenia[m.id].f && !k ? FARBA[m.c[0]] : '';
	dni[d] = [m.id, rok, obd, dalsie.map((x) => x.id).join(','), vlastne, farba].join('|').replace(/\|+$/, '');
	// the evening Mass with readings of its own
	const vecer = d.endsWith('-12-24') ? 'advent_december_24_v' : VECER[m.id];
	if (vecer) {
		const kv = vecer === 'advent_december_24_v' ? { n: 'PRIKÁZANÁ SLÁVNOSŤ', f: 'Biela', refs: narodenie.slice(0, 4) } : (kbs[`${m.id}|${rok}`] ?? kbs[m.id]).l[1];
		zapis(vecer, rok, 'SOLEMNITY', 'biela', '', kv);
		if (vecer !== 'advent_december_24_v') delete slavenia[vecer].p;
		dni[`${d}v`] = [vecer, rok, { holy_thursday_v: 'post', holy_saturday_v: 'velka_noc', advent_december_24_v: 'vianoce' }[vecer]].join('|');
	}
}
// readings that are the same in all three years are kept once
for (const id of new Set(Object.keys(oEvanjeliu).map((k) => k.split('|')[0]))) {
	const l = ['A', 'B', 'C'].map((r) => oEvanjeliu[`${id}|${r}`]);
	if (l.every((x) => x && JSON.stringify(x) === JSON.stringify(l[0]))) { oEvanjeliu[id] = l[0]; for (const r of ['A', 'B', 'C']) delete oEvanjeliu[`${id}|${r}`]; }
}
const riadky = (o: object) => '{\n' + Object.entries(o).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n') + '\n}';
const ciel = path.join(here, '../../apps/web/src/lib/server/kalendar.json');
fs.writeFileSync(ciel, `{\n"slavenia": ${riadky(slavenia)},\n"citania": ${riadky(oEvanjeliu)},\n"dni": ${riadky(dni)}\n}\n`);
console.log(`${Object.keys(dni).length} dní, ${Object.keys(slavenia).length} slávení, ${Object.keys(oEvanjeliu).length} čítaní`);

import { describe, expect, it } from 'vitest';
import zaklad from '#lib/server/zaradenie.json' with { type: 'json' };
import { den, dniMedzi } from '#lib/server/kalendar.ts';
import type { Den, Jks, Minuly, Piesen, Polozka, Typ, Zadanie } from './typy.ts';
import { DLZKY, nehodiSa } from './typy.ts';
import { denTyzdna, pravidla } from './den.ts';
import { kandidatiCast, zakaz, zostav, type Kniha } from './navrh.ts';
import { posun } from './ton.ts';
import jksKniha from './jks.json' with { type: 'json' };

// The labels of the real songs without their words, which are not in git: what a label forbids must hold on every day.
// KONTROLA_DB=<copy of the live database> runs the same over the real songs.
const zoZakladu = (): Piesen[] => Object.entries(zaklad as unknown as Record<string, Omit<Piesen, 'id'>>).map(([id, z], i) => ({
	...z, id: Number(id), title: `Pieseň ${id}`, artist: '', key: ['G', 'D', 'C', 'Am', 'E', 'F', 'Hm'][i % 7], naKontrolu: false, zaciatok: '', aleluja: z.ord === 'aleluja', dvojniky: z.dvojniky ?? []
}));
if (process.env.KONTROLA_DB) process.env.PARTSHEET_DB = process.env.KONTROLA_DB;
const piesne = process.env.KONTROLA_DB ? (await import('#lib/server/zaradenie.ts')).piesne(null) : zoZakladu();
const jks = jksKniha as Jks[], P = new Map(piesne.map((p) => [p.id, p])), J = new Map(jks.map((j) => [j.n, j]));
const rok = dniMedzi('2026-12-17', '2027-12-31');
const hlavne = rok.filter((x) => pravidla(x).omsa && ['SUNDAY', 'SOLEMNITY', 'FEAST'].includes(x.stupen));
const zadanie = (x: Partial<Zadanie> & { den: Den }): Zadanie => ({ typ: 'omsa', druh: 'mladeznicke', dlzka: 60, tema: '', ...x });
const ids = (l: Polozka[]) => l.flatMap((x) => (x.id ? [x.id] : []));

/** What is wrong with a programme of that day, in words. */
function chyby(l: Polozka[], z: Zadanie): string[] {
	const out: string[] = [], i = ids(l), { den } = z, pr = pravidla(den);
	if (new Set(i).size !== i.length || i.some((id) => P.get(id)?.dvojniky.some((d) => i.includes(d)))) out.push('dvakrát tá istá pieseň');
	if (new Set(l.map((x) => x.miesto)).size !== l.length) out.push('dve položky na jednom mieste');
	if (z.typ === 'omsa' && l.some((x) => x.miesto === 'gloria') !== pr.gloria) out.push('Glória');
	if (z.typ === 'omsa' && denTyzdna(den.d) === 'nedeľa' && !den.vecer && den.id !== 'commemoration_of_all_the_faithful_departed' && !l.some((x) => x.miesto === 'kredo')) out.push('v nedeľu chýba Krédo');
	for (const x of l) {
		if ((x.druh === 'piesen' || x.druh === 'jks') && !x.preco.length) out.push(`${x.t} bez dôvodu`);
		if (x.druh === 'jks' && J.get(-x.id!)?.t !== x.t) out.push(`JKS ${-x.id!} nie je ${x.t}`);
		if (x.druh !== 'piesen') continue;
		const p = P.get(x.id!)!;
		if (p.title !== x.t) out.push(`${x.t} nie je v spevníku`);
		if (den.obdobie === 'post' && p.aleluja) out.push(`${x.t}: aleluja v pôste`);
		if (p.obdobia.includes('vianoce') && den.obdobie !== 'vianoce' && p.obdobia.length === 1) out.push(`${x.t}: koleda mimo Vianoc`);
		if (p.ord && p.zhoda !== undefined && p.zhoda < 90 && !/Agnus|Sanctus/.test(p.title)) out.push(`${x.t}: iný text ako misál`);
		if (nehodiSa(p)) out.push(`${x.t}: nehodí sa do omše`);
		if (p.temy.includes('detska') || /slabik|zviera|úryvok|útržok|páry|kňazov|národné/i.test(p.poznamka)) out.push(`${x.t}: sama sa navrhnúť nemá (${p.poznamka})`);
	}
	return out;
}

describe('a Mass on every Sunday and feast of a year, each remembered', { timeout: 30_000 }, () => {
	for (const druh of ['mladeznicke', 'jks'] as const) it(druh, () => {
		expect.hasAssertions();
		const minule: Minuly[] = [], zle: string[] = [];
		let prazdne = 0, blizko = 0, poziciaJks = 0;
		for (const [i, x] of hlavne.entries()) {
			const z = zadanie({ den: x, druh }), l = zostav({ piesne, jks, minule }, z);
			zle.push(...chyby(l, z).map((c) => `${x.d} ${x.nazov}: ${c}`));
			prazdne += l.filter((p) => p.druh === 'prazdne').length;
			poziciaJks += l.filter((p) => p.druh === 'jks').length;
			const pred = minule.filter((m) => Date.parse(x.d) - Date.parse(m.d) < 15 * 864e5).flatMap((m) => m.piesne);
			blizko += ids(l).filter((id) => id > 0 && !P.get(id)!.ord && pred.includes(id)).length;
			minule.push({ id: i + 1, d: x.d, piesne: ids(l) });
		}
		expect(zle).toEqual([]);
		// a few places with nobody to sing for them are honest, most of a year is not
		expect(prazdne).toBeLessThan(hlavne.length * 0.15);
		expect(blizko).toBeLessThan(hlavne.length * 0.5);
		if (druh === 'jks') expect(poziciaJks).toBeGreaterThan(hlavne.length * 3);
		if (process.env.KONTROLA_DB) console.log(druh, { dni: hlavne.length, prazdne, blizko, poziciaJks });
	});

	it('keeps one setting of the Ordinary for a month, and the one a saved Mass has', () => {
		expect.hasAssertions();
		const mesiac = new Map<string, Set<number>>();
		for (const x of hlavne) for (const p of zostav({ piesne, jks, minule: [] }, zadanie({ den: x }))) if (p.preco[0]?.startsWith('celý ')) {
			const k = `${p.miesto} ${x.d.slice(0, 7)} ${x.obdobie}`;
			mesiac.set(k, (mesiac.get(k) ?? new Set()).add(p.id!));
		}
		for (const [k, s] of mesiac) expect([k, s.size]).toEqual([k, 1]);
		const ina = piesne.filter((p) => p.ord === 'svaty' && !p.obdobia.length && (p.zhoda ?? 100) >= 90).map((p) => p.id);
		for (const id of ina) {
			const svaty = zostav({ piesne, jks, minule: [{ id: 1, d: '2027-01-10', piesne: [id] }] }, zadanie({ den: den('2027-01-17')! })).find((p) => p.miesto === 'svaty')!;
			expect(svaty.id).toBe(id);
			expect(svaty.preco[0]).toBe('rovnaká ako 10. 1.');
		}
	});
});

describe('worship and adoration', () => {
	for (const typ of ['adoracia', 'vecerne', 'ranne'] as Typ[]) for (const dlzka of DLZKY[typ]) it(`${typ} takes ${dlzka} minutes on any day`, () => {
		expect.hasAssertions();
		for (const x of rok.filter((_, i) => i % 9 === 0)) {
			const z = zadanie({ typ, den: x, dlzka }), l = zostav({ piesne, jks, minule: [] }, z);
			expect([x.d, chyby(l, z)]).toEqual([x.d, []]);
			const spolu = l.reduce((a, p) => a + p.min, 0);
			expect(spolu).toBeGreaterThanOrEqual(dlzka - 6);
			expect(spolu).toBeLessThanOrEqual(dlzka + 4);
		}
	});

	it('moves a key by a tone at most, and leaves a key that was decided', () => {
		const z = zadanie({ typ: 'vecerne', den: den('2027-01-17')!, dlzka: 90 }), l = zostav({ piesne, jks, minule: [] }, z);
		const pohnute = l.filter((x) => x.pk !== undefined);
		for (const x of pohnute) expect([-2, -1, 1, 2].map((s) => posun(x.pk!, s))).toContain(x.k);
		const pevne = new Map(l.map((x) => [x.miesto, { ...x, ...(x.k ? { pk: x.k } : {}), rucne: true as const }]));
		expect(zostav({ piesne, jks, minule: [] }, z, { rucne: pevne }).map((x) => x.k)).toEqual([...pevne.values()].map((x) => x.k));
	});
});

describe('what a person decided', () => {
	const z = zadanie({ den: den('2026-12-20')! }), kniha: Kniha = { piesne, jks, minule: [] };
	it('stays, and nobody else takes the same song', () => {
		const [prva, druha] = kandidatiCast(kniha, 'prijimanie', z, new Set()).filter((k) => k.druh === 'piesen');
		const rucne = new Map([['prijimanie2', { miesto: 'prijimanie2', nazov: '', druh: 'piesen' as const, id: prva.id, t: prva.t, preco: ['vybrané ručne'], min: 5, rucne: true as const }]]);
		const l = zostav(kniha, z, { rucne });
		expect(l.find((x) => x.miesto === 'prijimanie2')).toMatchObject({ id: prva.id, nazov: 'Prijímanie, druhá' });
		expect(l.find((x) => x.miesto === 'prijimanie')!.id).not.toBe(prva.id);
		expect(druha.id).not.toBe(prva.id);
	});
	it('leaves out the places they left out', () => {
		expect(zostav(kniha, z, { vynechane: new Set(['vstup', 'podakovanie']) }).map((x) => x.miesto)).not.toContain('vstup');
	});
	it('says why a song may not be sung that day', () => {
		expect(zakaz({ ...piesne[0], obdobia: ['vianoce'] }, z.den)).toBe('patrí do iného obdobia (vianočná)');
		expect(zakaz({ ...piesne[0], obdobia: [], aleluja: true }, den('2027-02-28')!)).toBe('je v nej aleluja, v pôste sa nespieva');
	});
});

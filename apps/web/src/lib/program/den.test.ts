import { describe, expect, it } from 'vitest';
import { datum, denTyzdna, najdiDen, pravidla } from './den.ts';
import { den, dniMedzi } from '#lib/server/kalendar.ts';

const dnes = '2026-12-17'; // a Thursday
const dni = dniMedzi('2026-10-18', '2028-01-21');
const najde = (q: string) => { const r = najdiDen(q, dni, dnes); return r.mimo ? 'mimo' : r.dni[0]?.d ?? 'nič'; };

describe('najdiDen', () => {
	it.each(Object.entries({
		dnes: '2026-12-17', zajtra: '2026-12-18', pozajtra: '2026-12-19', sobota: '2026-12-19', 'v sobotu': '2026-12-19', piatok: '2026-12-18', 'v stredu': '2026-12-23', štvrtok: '2026-12-17',
		nedeľa: '2026-12-20', 'v nedeľu': '2026-12-20', 'budúca nedeľa': '2026-12-27', utorok: '2026-12-22', 'sobota večer': '2026-12-19', 'v piatok večer': '2026-12-18',
		'o týždeň': '2026-12-24', 'o 2 týždne': '2026-12-31', 'o dva týždne': '2026-12-31', 'o 3 dni': '2026-12-20', 'o rok': 'nič',
		'20. 12.': '2026-12-20', '20.12.2026': '2026-12-20', '20. decembra': '2026-12-20', '5.7.2027': '2027-07-05', '2027-05-16': '2027-05-16', '15. augusta': '2027-08-15', '1. 1. 2029': 'mimo', '31. 2.': 'nič', blabla: 'nič'
	}))('dátum „%s“', (q, d) => expect(najde(q)).toBe(d));

	it.each(Object.entries({
		Turíce: '2027-05-16', 'na Turíce': '2027-05-16', 'Zoslanie Ducha Svätého': '2027-05-16', 'nedeľa Zoslania Ducha Svätého': '2027-05-16', 'Tri krále': '2027-01-06', 'na Troch kráľov': '2027-01-06', 'Tri králi': '2027-01-06', 'Zjavenie Pána': '2027-01-06',
		'Krst Pána': '2027-01-10', Hromnice: '2027-02-02', 'Popolcová streda': '2027-02-10', 'na Popolcovú stredu': '2027-02-10', popolec: '2027-02-10', 'Kvetná nedeľa': '2027-03-21', 'na Kvetnú nedeľu': '2027-03-21',
		'Zelený štvrtok': '2027-03-25', 'na Zelený štvrtok': '2027-03-25', 'Veľký piatok': '2027-03-26', 'Biela sobota': '2027-03-27', 'Veľkonočná vigília': '2027-03-27', 'Veľká noc': '2027-03-28', 'na Veľkú noc': '2027-03-28', 'veľkonočný pondelok': '2027-03-29',
		'Božie milosrdenstvo': '2027-04-04', 'nedeľa Dobrého pastiera': '2027-04-18', Nanebovstúpenie: '2027-05-06', 'Božie telo': '2027-05-27', 'na Božie telo': '2027-05-27', Trojica: '2027-05-23', 'Božské srdce': '2027-06-04',
		'sv. Jozefa': '2027-03-19', 'svätý Jozef': '2027-03-19', 'sv. Peter a Pavol': '2027-06-29', 'Petra a Pavla': '2027-06-29', 'Cyril a Metod': '2027-07-05', 'Jána Krstiteľa': '2027-06-24', 'Ján Krstiteľ': '2027-06-24', Nanebovzatie: '2027-08-15',
		Sedembolestná: '2027-09-15', archanjeli: '2027-09-29', 'Všetkých svätých': '2027-11-01', dušičky: '2027-11-02', 'na dušičky': '2027-11-02', 'Krista Kráľa': '2027-11-21', 'Nepoškvrnené počatie': '2027-12-08', Mikuláš: '2027-12-06', 'svätý Ondrej': '2027-11-30',
		'Štedrý deň': '2026-12-24', 'Štedrý večer': '2026-12-24', polnočná: '2026-12-24', Vianoce: '2026-12-25', 'na Vianoce': '2026-12-25', 'Vianoce 2027': '2027-12-25', 'druhý sviatok vianočný': '2026-12-26', 'na Štefana': '2026-12-26', 'svätej rodiny': '2026-12-27',
		Silvester: '2026-12-31', 'Nový rok': '2027-01-01', '5. pôstna nedeľa': '2027-03-14', 'piata pôstna nedeľa': '2027-03-14', '12. nedeľa cez rok': '2027-06-20', '1. adventná nedeľa': '2027-11-28', Laetare: '2027-03-07'
	}))('sviatok „%s“', (q, d) => expect(najde(q)).toBe(d));

	it('opens the evening Mass on the days people mean it', () => {
		for (const q of ['polnočná', '24. 12.', 'zelený štvrtok', '25. 3.']) expect(najdiDen(q, dni, dnes).dni[0].vecer).toBe(true);
	});

	it('finds every Sunday, solemnity and feast by its official name', () => {
		for (const x of dni.filter((x) => ['SUNDAY', 'SOLEMNITY', 'FEAST'].includes(x.stupen) && x.d >= dnes)) {
			expect(najde(x.nazov), x.nazov).toBe(dni.find((y) => y.nazov === x.nazov && y.d >= dnes)!.d);
		}
	});
});

describe('kalendár', () => {
	const vsetko = dniMedzi('2026-11-29', '2037-12-31');

	it('has every day to the end of 2037 and every Sunday and feast with its readings', () => {
		expect(new Set(vsetko.map((x) => x.d)).size).toBe(4051);
		for (const x of vsetko) {
			expect(x.nazov, x.d).toBeTruthy();
			if (['SUNDAY', 'SOLEMNITY', 'FEAST'].includes(x.stupen) && pravidla(x).omsa) expect(x.citania && x.evanjelium && x.temy.length, `${x.d} ${x.nazov}`).toBeTruthy();
			if (denTyzdna(x.d) === 'nedeľa') expect(['SUNDAY', 'SOLEMNITY', 'FEAST'].includes(x.stupen) || x.id === 'commemoration_of_all_the_faithful_departed', x.d).toBe(true);
		}
	});

	// read on lc.kbs.sk on 17. 12. 2026
	it.each([
		['2026-12-18', 'Piatok po 3. adventnej nedeli'], ['2026-12-22', 'Utorok po 4. adventnej nedeli'], ['2027-12-17', 'Piatok po 3. adventnej nedeli'], ['2027-12-23', 'Štvrtok po 4. adventnej nedeli'],
		['2028-03-20', 'Svätého Jozefa, ženícha preblahoslavenej Panny Márie'], ['2028-06-24', 'Narodenie svätého Jána Krstiteľa'], ['2030-06-29', 'Svätých Petra a Pavla, apoštolov'], ['2030-12-09', 'Nepoškvrnené počatie preblahoslavenej Panny Márie'],
		['2032-04-05', 'Zvestovanie Pána'], ['2033-06-23', 'Narodenie svätého Jána Krstiteľa'], ['2033-06-24', 'Najsvätejšieho Srdca Ježišovho'], ['2036-05-22', 'Nanebovstúpenie Pána'], ['2037-12-27', 'Svätej rodiny – Ježiša, Márie a Jozefa']
	])('%s: %s', (d, nazov) => expect(den(d)?.nazov).toBe(nazov));

	it('knows what the Mass has', () => {
		const p = (d: string) => { const { omsa, gloria, kredo, aleluja, kyrie, sekvencia } = pravidla(den(d)!); return [omsa && 'omša', gloria && 'glória', kredo && 'krédo', aleluja && 'aleluja', kyrie && 'kyrie', sekvencia].filter(Boolean).join(' '); };
		expect(p('2026-12-20')).toBe('omša krédo aleluja kyrie'); // Advent Sunday
		expect(p('2027-01-17')).toBe('omša glória krédo aleluja kyrie'); // a Sunday of the year
		expect(p('2027-02-10')).toBe('omša'); // Ash Wednesday
		expect(p('2027-03-19')).toBe('omša glória krédo kyrie'); // St Joseph in Lent
		expect(p('2027-03-25v')).toBe('omša glória kyrie'); // the Lord's Supper
		expect(pravidla(den('2027-03-26')!).omsa).toBe(false); // Good Friday
		expect(p('2027-03-28')).toBe('omša glória krédo aleluja kyrie povinna'); // Easter
		expect(p('2027-03-30')).toBe('omša glória aleluja kyrie'); // in the octave
		expect(p('2027-11-30')).toBe('omša glória aleluja kyrie'); // an apostle in Advent
		expect(p('2031-11-02')).toBe('omša aleluja kyrie'); // All Souls on a Sunday
		expect(p('2027-01-11')).toBe('omša aleluja kyrie'); // a weekday
		expect(datum('2027-03-28')).toBe('28. 3. 2027');
	});
});

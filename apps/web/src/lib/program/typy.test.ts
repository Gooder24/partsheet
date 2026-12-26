import { describe, expect, it } from 'vitest';
import { kamSaHodi, nehodiSa, znacky, type Zaradenie } from './typy.ts';

const z = (x: Partial<Zaradenie>): Zaradenie => ({ ord: null, casti: [], obdobia: [], temy: [], chvaly: [], zivost: 3, adoracia: false, poznamka: '', ...x });
const mena = (x: Partial<Zaradenie>) => znacky(z(x)).map((t) => `${t.group}: ${t.name}`);

describe('the marks of a song', () => {
	it('say of a liturgical song only the part of the Mass', () => {
		expect(mena({ ord: 'gloria', temy: ['chvala'], casti: ['vstup'] })).toEqual(['Liturgické: Sláva Bohu']);
		expect(kamSaHodi(z({ ord: 'gloria' }))).toBe('liturgická, Sláva Bohu');
	});
	it('say when an ordinary song is sung, its season and themes', () => {
		expect(mena({ casti: ['zaver', 'vstup'], adoracia: true, chvaly: ['chvala', 'maria'], obdobia: ['advent'], temy: ['maria', 'chvala'] }))
			.toEqual(['Kedy: záver', 'Kedy: úvod', 'Kedy: adorácia', 'Kedy: chvály', 'Obdobie: advent', 'Téma: Mária']);
		expect(mena({ chvaly: ['maria', 'chvala'] })).toEqual([]);
		expect([nehodiSa(z({ temy: ['detska'] })), nehodiSa(z({ casti: ['zaver'] }))]).toEqual([true, false]);
	});
});

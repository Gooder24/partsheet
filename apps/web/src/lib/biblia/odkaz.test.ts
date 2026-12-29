import { describe, expect, it } from 'vitest';
import { citajOdkaz, najdiKnihy, pisOdkaz } from './odkaz.ts';
import { KNIHY } from './knihy.ts';

const cez = (s: string) => { const o = citajOdkaz(s); return o && pisOdkaz(o); };
describe('a reference to the Bible', () => {
	it.each([
		['Jn 1, 1-18', 'Jn 1, 1-18'], ['Jn 1, 1-5. 9-14', 'Jn 1, 1-5. 9-14'], ['Ž 80, 2+3bc. 15-16', 'Ž 80, 2. 3. 15-16'], ['Mk 2, 23 – 3, 6', 'Mk 2, 23 – 3, 6'],
		['Iz 63, 16d-17. 19de; 64, 2c-7', 'Iz 63, 16-17. 19; 64, 2-7'], ['1 Kor 12, 3b-7. 12-13', '1 Kor 12, 3-7. 12-13'], ['Ž 81, 3-4. 5-6b. 6c-8a. 10-11b', 'Ž 81, 3-4. 5-6. 6-8. 10-11'],
		['(Ch) Lk 1, 46b-48. 49-50', 'Lk 1, 46-48. 49-50'], ['Flm 9b-10. 12-17', 'Flm 9-10. 12-17'], ['Hebr 4, 14-16; 5, 7-9', 'Hebr 4, 14-16; 5, 7-9']
	])('%s of the lectionary', (s, ma) => expect(cez(s)).toBe(ma));
	it.each([
		['ján 3 16', 'Jn 3, 16'], ['jana 3,16-18', 'Jn 3, 16-18'], ['1kor13,4-7', '1 Kor 13, 4-7'], ['žalm 23', 'Ž 23'], ['z23', 'Ž 23'], ['zalm 23 (22)', 'Ž 23'], ['Matúš 5:3-12', 'Mt 5, 3-12'], ['1. list Korinťanom 13', '1 Kor 13'],
		['prvý list Jánov 4,8', '1 Jn 4, 8'], ['jób 1-2', 'Jób 1-2'], ['júd 3', 'Júd 3'], ['lk 15, 11–32.', 'Lk 15, 11-32']
	])('%s as people type it', (s, ma) => expect(cez(s)).toBe(ma));
	it.each(['láska', 'Boh je láska', '3 16', 'Jn 3, 18-16', 'xyz 3, 4', 'ján', ''])('%s is none', (s) => expect(cez(s)).toBeNull());
	it('knows all 73 books by their mark, their name and its beginning', () => {
		expect(KNIHY).toHaveLength(73);
		for (const k of KNIHY) { expect(najdiKnihy(k.zn)[0]).toBe(k); expect([k.nazov, najdiKnihy(k.nazov)[0]?.zn]).toEqual([k.nazov, k.zn]); }
		expect(najdiKnihy('sirach')[0].zn).toBe('Sir');
	});
});

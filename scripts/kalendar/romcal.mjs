// The general Roman calendar with Slovakia's own days for the given years, printed as one line of JSON.
// romcal is somebody else's code, so it runs in a throwaway VM (README.md); nothing of it goes into Partsheet.
import { Romcal } from 'romcal';
import { Slovakia_Sk } from '@romcal/calendar.slovakia';

const [from, to] = process.argv.slice(2).map(Number);
const romcal = new Romcal({ localizedCalendar: Slovakia_Sk, scope: 'gregorian' });
const out = {};
for (let year = from; year <= to; year++) {
	for (const [day, list] of Object.entries(await romcal.generateCalendar(year))) {
		out[day] = list.map((x) => ({ id: x.id, n: x.name, r: x.rank, c: x.colors, s: x.seasons, y: x.cycles.sundayCycle, opt: x.isOptional }));
	}
}
console.log('JSON>' + JSON.stringify(out));

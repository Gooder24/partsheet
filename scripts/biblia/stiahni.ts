// Downloads the chapters of the Bible from dkc.kbs.sk, one at a time, into a folder; what is there already is not asked for
// again. Usage: node scripts/biblia/stiahni.ts <folder>
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as cakaj } from 'node:timers/promises';
import { KNIHY } from '../../apps/web/src/lib/biblia/knihy.ts';

const kam = process.argv[2];
if (!kam) throw new Error('Usage: node scripts/biblia/stiahni.ts <folder>');
fs.mkdirSync(kam, { recursive: true });
/** "1 Sam" is 1sam on the site, "Ž" is z. */
const adresa = (zn: string) => zn.normalize('NFD').replace(/[\u0300-\u036f ]/g, '').toLowerCase();

for (const k of KNIHY) {
	let kap = 1;
	for (; kap <= 160; kap++) {
		const zn = adresa(k.zn), subor = path.join(kam, `${zn}_${kap}.html`);
		let html = fs.existsSync(subor) ? fs.readFileSync(subor, 'utf8') : '';
		for (let pokus = 1; !html; pokus++) {
			try {
				const r = await fetch(`https://dkc.kbs.sk/dkc.php?hl=&din=${zn}${kap}`, { signal: AbortSignal.timeout(20_000) });
				if (!r.ok) throw new Error(`HTTP ${r.status}`);
				html = (await r.text()) || ' ';
			} catch (e) {
				if (pokus === 4) throw e;
				await cakaj(pokus * 3000);
			}
			await cakaj(150);
		}
		// past the last chapter there is nothing; a book of one chapter comes whole again, its verses have no chapter in their id
		if (!/<var id=/.test(html) || (kap > 1 && !html.includes(`<var id='${zn}_${kap}_`))) break;
		fs.writeFileSync(subor, html);
	}
	console.log(k.zn, kap - 1);
}

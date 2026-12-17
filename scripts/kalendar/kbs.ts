// node kbs.ts <romcal.json> <folder>: the Sundays, solemnities and feasts of lc.kbs.sk, the bishops' calendar: their
// names, colours and the references of their readings (never the texts, those are the publisher's), into citania.json.
// Each celebration once, and once per Sunday cycle when it moves; a page already in the folder is not asked for again.
import fs from 'node:fs';
import path from 'node:path';
import { hlavne, sHodnostou, type RomcalDen } from './spolocne.ts';

const [calFile, dir] = process.argv.slice(2);
const cal = JSON.parse(fs.readFileSync(calFile, 'utf8')) as Record<string, RomcalDen[]>;
fs.mkdirSync(dir, { recursive: true });

// the days a celebration falls on: one day of the year means the same readings every year
const naDnoch = new Map<string, Set<string>>();
for (const [d, l] of Object.entries(cal)) naDnoch.set(hlavne(l).id, (naDnoch.get(hlavne(l).id) ?? new Set()).add(d.slice(5)));
const chcem = new Map<string, string>(); // key → the first day it is on, one already downloaded when there is one
for (const [d, l] of Object.entries(cal)) {
	const m = hlavne(l);
	if (!sHodnostou(m)) continue;
	const k = naDnoch.get(m.id)!.size === 1 ? m.id : `${m.id}|${m.y.at(-1)}`;
	const mam = (x: string) => fs.existsSync(path.join(dir, `${x}.html`));
	if (!chcem.has(k) || (!mam(chcem.get(k)!) && mam(d))) chcem.set(k, d);
}

const entity = (s: string) => s.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&#039;|&apos;/g, "'").replace(/&ndash;/g, '–').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const text = (html: string) => entity(html.replace(/<span class='lcFARBA[\s\S]*?<\/span>|<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

const out: Record<string, { d: string; l: { n: string; f: string | null; refs: [string, string][] }[] }> = {};
for (const [k, d] of [...chcem].sort((a, b) => a[1].localeCompare(b[1]))) {
	const file = path.join(dir, `${d}.html`);
	if (!fs.existsSync(file)) {
		const res = await fetch(`https://lc.kbs.sk/?den=${d.replaceAll('-', '')}`, { headers: { 'user-agent': 'Mozilla/5.0' } });
		if (!res.ok) throw new Error(`${res.status} ${d}`);
		fs.writeFileSync(file, await res.text());
		await new Promise((r) => setTimeout(r, 1000));
	}
	const l = fs.readFileSync(file, 'utf8').split(/(?=<h2 title=')/).slice(1).map((p) => {
		const h = /<h2 title='[^']*'>([\s\S]*?)<\/h2>/.exec(p)?.[1] ?? '';
		return { n: text(h), f: /Liturgická farba: ([^'"]+)/.exec(h)?.[1] ?? null,
			refs: [...p.split("class='lcBODY'")[0].matchAll(/<p class="lcSUR" title="([^"]*)"><label>([\s\S]*?)<\/label>/g)].map((m): [string, string] => [entity(m[1]), text(m[2])]) };
	});
	out[k] = { d, l };
}
fs.writeFileSync(path.join(import.meta.dirname, 'citania.json'), '{\n' + Object.entries(out).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n') + '\n}\n');
console.log(`${Object.keys(out).length} slávení v citania.json`);

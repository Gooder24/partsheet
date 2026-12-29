// Puts the chapters downloaded by stiahni.ts together as the file the app reads, with an index of words.
// Usage: node scripts/biblia/postav.ts <folder> <biblia.sqlite> [name of the translation]
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { KNIHY } from '../../apps/web/src/lib/biblia/knihy.ts';
import { SCHEMA } from '../../apps/web/src/lib/biblia/schema.ts';

const [z, von, meno = 'Slovenský katolícky preklad'] = process.argv.slice(2);
if (!z || !von) throw new Error('Usage: node scripts/biblia/postav.ts <folder> <biblia.sqlite> [name of the translation]');
const ENTITY: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', ndash: '–', mdash: '—', hellip: '…', shy: '' };
const cisty = (h: string) => h.replace(/<[^>]+>/g, '').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&([a-z]+);/g, (m, n) => ENTITY[n] ?? m).replace(/\s+/g, ' ').trim();

fs.rmSync(von, { force: true });
const db = new DatabaseSync(von);
db.exec(SCHEMA);
db.prepare('INSERT INTO preklad (meno) VALUES (?)').run(meno);
db.exec('BEGIN');
const vloz = db.prepare('INSERT INTO vers (kniha, kap, vers, pism, odsek, nadpis, text) VALUES (?, ?, ?, ?, ?, ?, ?)');
let spolu = 0;
const pozor: string[] = [];
for (const k of KNIHY) {
	const zn = k.zn.normalize('NFD').replace(/[\u0300-\u036f ]/g, '').toLowerCase();
	let kap = 1;
	for (; fs.existsSync(path.join(z, `${zn}_${kap}.html`)); kap++) {
		// the notes under a verse and the Hebrew letters of an alphabetic psalm are not its text; the introduction to the
		// Lamentations, marked "*", is a verse 0
		const html = fs.readFileSync(path.join(z, `${zn}_${kap}.html`), 'utf8').replace(/<div class='dkcHEAD'>[\s\S]*?<div class='dkcTEXT'>/, '')
			.replace(/<span id='ppc-[^>]*>[\s\S]*?<\/span>/g, '').replace(/<var class='abc'>[\s\S]*?<\/var\s*>/g, '')
			.replace(/(<span[^>]*>)\s+(?=<var id=)/g, '$1').replace(/(<var id='\w+_0'>)\*<\/var>([\s\S]*?)(?=<\/p>)/g, '<span>$10</var>$2</span>');
		// a verse goes from its number to the next one; what stands after its closing </span> (a heading, the start of a
		// paragraph) belongs to the verse after it
		const [uvod, ...verse] = html.split(/(?=<span[^>]*><var id=)/);
		let medzi = uvod, pred = 0;
		for (const cely of verse) {
			const [, znak, zvysok] = /^<span[^>]*><var id='[^']*'>([^<]*)<\/var>([\s\S]*)$/.exec(cely)!;
			const konci = cisty(zvysok.slice(0, zvysok.lastIndexOf('</span>'))) ? zvysok.lastIndexOf('</span>') : -1, text = konci < 0 ? zvysok.split(/<\/(?:p|div)>\s*(?:<\/div>|<p>|$)/)[0] : zvysok.slice(0, konci);
			// "14(15)" is a verse with another number in other Bibles, "18Vg" one more reading of it, "(1)" a verse only the
			// Vulgate has: it stands after the one before it
			const [, c, p2 = ''] = /^(\d+)(?:\(\d+[\d,]*\))?([a-zA-Z]*)$/.exec(znak.trim()) ?? [], cislo = c ?? (pred || 0), pism = c ? p2 : znak.trim();
			// a part of the book ("Časť druhá") and a note in brackets are headings too
			const nadpis = medzi.replace(/<[Uu]>[\s\S]*?<\/[Uu]>/g, '').split(/<\/?(?:b|h[1-6]|p|div)\b[^>]*>/i).map((x) => cisty(x).replace(/[\s.,–-]+$/, '')).filter(Boolean).join('. ');
			const riadky = text.split(/<br\s*\/?>|<\/(?:p|div)>/i).map(cisty).filter(Boolean);
			// "(21)" with nothing in it is a verse this translation leaves out
			if (!riadky.length) {
				if (c) pozor.push(`${k.zn} ${kap}, ${cislo}: prázdny`);
				else pred++;
				medzi = zvysok;
				continue;
			}
			if (nadpis.length > 90) pozor.push(`${k.zn} ${kap}, ${cislo}: dlhý nadpis „${nadpis}“`);
			if (+cislo && +cislo !== pred + 1 && !pism) pozor.push(`${k.zn} ${kap}: po verši ${pred} je ${znak}`);
			pred = +cislo;
			vloz.run(k.cislo, kap, +cislo, pism, /<p\b|<div class=.blok/i.test(medzi) ? 1 : 0, nadpis, riadky.join('\n'));
			spolu++;
			medzi = konci < 0 ? zvysok.slice(text.length) : zvysok.slice(konci + 7);
		}
	}
	// a verse the page has and the file does not would be missed by whoever looks it up
	for (let i = 1; i < kap; i++) {
		const je = new Set((db.prepare('SELECT vers FROM vers WHERE kniha = ? AND kap = ?').all(k.cislo, i) as { vers: number }[]).map((v) => v.vers));
		const chyba = [...fs.readFileSync(path.join(z, `${zn}_${i}.html`), 'utf8').matchAll(new RegExp(`<var id='${zn}_${i}_(\\d+)'`, 'g'))].map((m) => Number(m[1])).filter((v) => !je.has(v));
		if (!je.size || chyba.length) pozor.push(`${k.zn} ${i}: chýbajú verše ${chyba.join(', ') || 'všetky'}`);
	}
	if (kap === 1) pozor.push(`${k.zn}: chýba celá`);
}
db.exec("INSERT INTO vers_fts (vers_fts) VALUES ('rebuild'); COMMIT; INSERT INTO vers_fts (vers_fts) VALUES ('optimize'); VACUUM;");
db.close();
console.log(`${spolu} veršov, ${(fs.statSync(von).size / 1e6).toFixed(1)} MB`);
if (pozor.length) console.log(pozor.join('\n'));

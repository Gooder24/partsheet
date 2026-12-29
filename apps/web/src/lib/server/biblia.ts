import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { dbFile } from './db.ts';
import { KNIHY } from '#lib/biblia/knihy.ts';
import { citajOdkaz, KONIEC, najdiKnihy, pisOdkaz, type Odkaz, type Usek } from '#lib/biblia/odkaz.ts';
import type { Odsek, Telo } from '#lib/program/telo.ts';

// The whole Bible in data/biblia.sqlite, made by scripts/biblia (its README says from what and with whose permission). The
// text is not in git: without the file the app works on, only without the Bible.
const subor = process.env.PARTSHEET_BIBLIA ?? path.join(path.dirname(dbFile), 'biblia.sqlite');
let db: DatabaseSync | null = null;
const otvor = () => {
	if (!db && fs.existsSync(subor)) (db = new DatabaseSync(subor, { readOnly: true })).exec('PRAGMA cache_size = -500');
	return db;
};
export const mameBibliu = () => !!otvor();

interface Vers { id: number; kniha: number; kap: number; vers: number; pism: string; odsek: number; nadpis: string; text: string }
const NAJVIAC = 400;
const verse = (kniha: number, u: Usek) => otvor()?.prepare('SELECT * FROM vers WHERE kniha = ? AND kap * 1000 + vers BETWEEN ? AND ? ORDER BY id LIMIT ?')
	.all(kniha, u.k1 * 1000 + u.v1, u.k2 * 1000 + u.v2, NAJVIAC) as unknown as Vers[] | undefined;

/** The words of a place, its paragraphs and strophes kept; null when the Bible has nothing there. */
export function pasaz(o: Odkaz): Telo | null {
	const odseky: Odsek[] = [];
	for (const [i, u] of o.useky.entries()) {
		for (const [j, v] of (verse(o.kniha.cislo, u) ?? []).entries()) {
			const proza = !v.text.includes('\n'), riadky = v.text.split('\n').map((t, k) => ({ t, ...(k ? {} : { v: v.vers }) }));
			const p = odseky.at(-1);
			// a verse left out starts a new paragraph, as does a poem after a story
			if (p && !v.odsek && !(j === 0 && i) && !!p.proza === proza) p.r.push(...riadky);
			else odseky.push({ r: riadky, ...(proza ? { proza: true as const } : {}), ...(v.nadpis && v.odsek ? { nadpis: v.nadpis } : {}) });
		}
	}
	return odseky.length ? { odseky } : null;
}

export interface NajdenyText { odkaz: string; t: string; ukazka: string; kniha: string }
const kratko = (s: string, n = 110) => { const t = s.replace(/\s+/g, ' '); return t.length > n ? `${t.slice(0, n).replace(/[\s.,;:–-]+\S*$/, '')}…` : t; };
const polozka = (o: Odkaz): NajdenyText | null => {
	const t = pasaz(o);
	return t && { odkaz: pisOdkaz(o), t: pisOdkaz(o), kniha: o.kniha.nazov, ukazka: kratko(t.odseky.flatMap((x) => x.r.map((r) => r.t)).join(' ')) };
};

/** The paragraph a verse stands in, from its heading to the next one. */
function odsekOkolo(o: Odkaz): Odkaz | null {
	const u = o.useky[0], l = verse(o.kniha.cislo, { k1: u.k1, v1: 0, k2: u.k1, v2: KONIEC }) ?? [];
	let od = l.findIndex((v) => v.vers >= u.v1);
	if (od < 0) return null;
	while (od > 0 && !l[od].nadpis) od--;
	let po = l.findIndex((v, i) => i > od && v.nadpis && v.vers > u.v2);
	if (po < 0) po = l.length;
	return { kniha: o.kniha, useky: [{ k1: u.k1, v1: l[od].vers, k2: u.k1, v2: l[po - 1].vers }] };
}

/** What the Bible has for what someone typed: the place itself and what is around it, or the verses with those words. */
export function hladajVBiblii(q: string): NajdenyText[] {
	const d = otvor(), text = q.trim().slice(0, 100);
	if (!d || text.length < 2) return [];
	const o = citajOdkaz(text);
	if (o) {
		const jeden = o.useky.length === 1, u = o.useky[0], cela = u.v1 === 0 && u.v2 === KONIEC;
		const okolo = jeden && !cela && u.k1 === u.k2 ? [odsekOkolo(o), { kniha: o.kniha, useky: [{ k1: u.k1, v1: 0, k2: u.k1, v2: KONIEC }] }] : [];
		const l = [o, ...okolo].flatMap((x) => (x ? (polozka(x) ?? []) : []));
		return l.filter((x, i) => l.findIndex((y) => y.odkaz === x.odkaz) === i);
	}
	const knihy = najdiKnihy(text).slice(0, 3).map((k): NajdenyText => ({ odkaz: '', t: k.zn, kniha: k.nazov, ukazka: 'napíš aj kapitolu a verše' }));
	const slova = text.normalize('NFC').match(/[\p{L}\p{N}]+/gu) ?? [];
	if (!slova.length || slova.join('').length < 3) return knihy;
	// words as they are typed, the last one maybe not finished
	const dopyt = slova.map((w, i) => (i === slova.length - 1 ? `"${w}"*` : `"${w}"`)).join(' ');
	const najdi = d.prepare('SELECT v.* FROM vers_fts f JOIN vers v ON v.id = f.rowid WHERE vers_fts MATCH ? ORDER BY (v.kniha >= 47) DESC, bm25(vers_fts) LIMIT 20');
	const l = (slova.length > 1 ? (najdi.all(`"${slova.join(' ')}"`) as unknown as Vers[]) : []);
	for (const v of najdi.all(dopyt) as unknown as Vers[]) if (l.length < 20 && !l.some((x) => x.id === v.id)) l.push(v);
	return [...knihy, ...l.map((v): NajdenyText => {
		const kniha = KNIHY[v.kniha - 1];
		return { odkaz: pisOdkaz({ kniha, useky: [{ k1: v.kap, v1: v.vers, k2: v.kap, v2: v.vers }] }), t: `${kniha.zn} ${v.kap}, ${v.vers}`, kniha: kniha.nazov, ukazka: kratko(v.text, 160) };
	})];
}

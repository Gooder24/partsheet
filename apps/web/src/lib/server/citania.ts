import fs from 'node:fs';
import path from 'node:path';
import { parse, type HTMLElement } from 'node-html-parser';
import { dbFile } from './db.ts';
import { den } from './kalendar.ts';
import { sekciaDna, type Citanie, type Sekcia, type VyberCitania } from '#lib/biblia/citania.ts';
import { temyTextu } from '#lib/program/odhad.ts';
import type { Odsek, Riadok } from '#lib/program/telo.ts';

// The readings of a day come from the page of the bishops' calendar, once: they stay in data/citania/<day>.json, next to
// the database, so a programme prepared at home is projected in a church without a signal and nobody asks the page twice.
const priecinok = path.join(path.dirname(dbFile), 'citania');
const DEN = /^\d{4}-\d\d-\d\d$/;

// the page has the texts of the readings encoded twice ("Å½" is "Ž"), its headings are right: a run of characters
// that reads as UTF-8 again is mended, anything else stays
const utf8 = new TextDecoder('utf-8', { fatal: true });
export const oprav = (s: string) => s.replace(/(?:[\u00c2-\u00f4][\u0080-\u00bf]+)+/g, (m) => {
	try { return utf8.decode(Uint8Array.from(m, (c) => c.charCodeAt(0))); } catch { return m; }
});
const cisty = (s: string) => s.replace(/[\s\u00a0]+/g, ' ').trim();
/** The text of an element with its line breaks. */
const riadky = (e: HTMLElement) => parse(e.innerHTML.replace(/\s*\n\s*/g, ' ').replace(/<br\s*\/?>/gi, '\n')).text.split('\n').map(cisty).filter(Boolean);

function citanie(e: HTMLElement): Citanie | null {
	const h = e.querySelector('h4');
	if (!h) return null;
	const odkaz = cisty(h.querySelector('span')?.text ?? ''), nadpis = cisty(h.text).slice(0, -odkaz.length || undefined).trim();
	const zalm = e.classList.contains('lcZALM');
	const c: Citanie = { co: zalm ? 'zalm' : /evanjeli|pašie|umučenie/i.test(nadpis) ? 'evanjelium' : /sekvencia/i.test(nadpis) ? 'sekvencia' : 'citanie', nadpis, odkaz, veta: cisty(riadky(e.querySelector('h5') ?? parse('')).join('. ')), odseky: [] };
	const vers = (trieda: string) => { const v = e.querySelector(trieda); return v ? cisty(v.text.replace(/^\s*R\.:/, '')) : ''; };
	const refren = vers('.lcRESPblock'), pred = vers('.lcVPEblock');
	// "… alebo Aleluja.": the choice is not a part of the refrain
	if (refren) c.refren = refren.replace(/\s+alebo:?\s+Aleluja.*$/i, '');
	if (pred) c.vers = pred;
	for (const x of e.querySelectorAll('p, div')) {
		if (/lcRESPblock|lcVPEblock|dovetok|lcMOD|\binfo\b/.test(x.classNames)) continue;
		if (zalm || c.co === 'sekvencia') {
			// a strophe ends where the people answer
			let r: Riadok[] = [];
			for (const l of riadky(x)) {
				const koniec = /\s*R\.\s*$/.test(l), t = cisty(l.replace(/\s*R\.\s*$/, '').replace(/\s*[*†]\s*$/, ''));
				if (t) r.push({ t });
				if (koniec && r.length) { c.odseky.push({ r }); r = []; }
			}
			if (r.length) c.odseky.push({ r });
		} else {
			const r = riadky(x);
			if (r.length) c.odseky.push({ r: r.map((t): Riadok => ({ t })), ...(r.length === 1 ? { proza: true as const } : {}) } satisfies Odsek);
		}
	}
	return c.odseky.length ? c : null;
}

/** The Masses of the page of a day, each with its readings. */
export function precitajStranku(html: string): Sekcia[] {
	const out: Sekcia[] = [];
	for (const cast of oprav(html).split(/(?=<h2\s+title=)/).slice(1)) {
		const meno = cisty(parse(/<h2[^>]*>([\s\S]*?)<\/h2>/.exec(cast)?.[1].replace(/<span class='lcFARBA[\s\S]*?<\/span>/g, '') ?? '').text);
		const telo = cast.split(/class=['"]lcBODY['"]>?/)[1] ?? '';
		// Christmas has three Masses, a solemnity its vigil: each under a heading of its own
		for (const [i, kus] of telo.split(/(?=<h3 class="lcSEKCIAtitul)/).entries()) {
			const pod = i ? cisty(parse(/<h3[^>]*>([\s\S]*?)<\/h3>/.exec(kus)?.[1] ?? '').text) : '', l: Citanie[] = [];
			let alebo = false;
			for (const e of parse(kus).querySelectorAll('div.lcCITANIE, p.lcMOD')) {
				if (e.tagName === 'P') { alebo = /alebo/i.test(e.text); continue; }
				const c = citanie(e);
				if (c) l.push(alebo ? { ...c, alebo: true } : c);
				alebo = false;
			}
			if (l.length) out.push({ meno: [meno, pod].filter(Boolean).join(', '), l });
		}
	}
	return out;
}

const subor = (d: string) => path.join(priecinok, `${d}.json`);
/** The readings of a day that are here already, null when nobody has asked for them yet. */
export function citaniaTu(d: string): Sekcia[] | null {
	if (!DEN.test(d)) return null;
	try { return JSON.parse(fs.readFileSync(subor(d), 'utf8')) as Sekcia[]; } catch { return null; }
}

const caka = new Map<string, Promise<Sekcia[] | null>>(), nesloTo = new Map<string, number>();
/** The readings of a day, from the page when they are not here yet; null when the page does not answer. */
export function citaniaDna(d: string): Promise<Sekcia[] | null> {
	const tu = citaniaTu(d);
	if (tu) return Promise.resolve(tu);
	if (!DEN.test(d) || !(den(d) ?? den(`${d}v`)) || process.env.PARTSHEET_CITANIA === 'nie' || Date.now() - (nesloTo.get(d) ?? 0) < 60_000) return Promise.resolve(null);
	let p = caka.get(d);
	if (!p) caka.set(d, (p = stiahni(d).catch(() => null).then((l) => { caka.delete(d); if (!l) nesloTo.set(d, Date.now()); return l; })));
	return p;
}
async function stiahni(d: string): Promise<Sekcia[] | null> {
	const r = await fetch(`https://lc.kbs.sk/?den=${d.replaceAll('-', '')}`, { headers: { 'user-agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(8000) });
	const l = r.ok ? precitajStranku(await r.text()) : [];
	// a page that came without a Gospel is not whole, or is not what it was
	if (!l.some((s) => s.l.some((c) => c.co === 'evanjelium'))) return null;
	fs.mkdirSync(priecinok, { recursive: true });
	const tmp = `${subor(d)}.${process.pid}.tmp`;
	fs.writeFileSync(tmp, JSON.stringify(l));
	fs.renameSync(tmp, subor(d));
	return l;
}

export const jedno = (l: readonly Sekcia[], i: number): Citanie | undefined => l.flatMap((s) => s.l)[i];
/** The readings to choose from for a day of the calendar: those of its own Mass first, then the others of that date. */
export function naVyber(kluc: string, sekcie: readonly Sekcia[]): VyberCitania[] {
	const d = den(kluc), svoja = d ? sekciaDna(sekcie, d) : 0;
	let i = 0;
	const l = sekcie.map((s) => s.l.map((c): VyberCitania => ({ i: i++, co: c.co, odkaz: c.odkaz, veta: c.veta, sekcia: s.meno, zaciatok: c.refren ?? c.odseky[0].r[0].t.slice(0, 90), temy: temyTextu([c.veta, c.refren ?? '', ...c.odseky.flatMap((o) => o.r.map((r) => r.t))].join(' ')), ...(c.alebo ? { alebo: true as const } : {}) })));
	return [...(l[svoja] ?? []), ...l.filter((_, k) => k !== svoja).flat()];
}

import { all, one } from './db.ts';
import type { User } from './auth.ts';
import { decorateIds, type Viewer } from './songs.ts';
import { saveSongbook } from './songbookEdit.ts';
import { replaceSongbookKeys, songbookKeys } from './songbookKeys.ts';
import { den, dniMedzi, dnes } from './kalendar.ts';
import { programy, zapisProgram, type Ulozena, type Ulozeny } from './programStore.ts';
import { piesne, slovenskaTonina } from './zaradenie.ts';
import { datum, denSlavenia, denTyzdna, kedyJe, klucDna, menoDna, plusDni, pravidla } from '#lib/program/den.ts';
import { VSETKY_MODLITBY } from '#lib/program/ruzenec.ts';
import { preklady } from './biblia.ts';
import { citaniaTu, naVyber } from './citania.ts';
import { cistyText, slovo } from './texty.ts';
import { DLZKY, jeKluc, NALADY, PODLA, suhrn, TEMY, TYPY, type Den, type Jks, type Minuly, type Piesen, type Polozka, type Typ } from '#lib/program/typy.ts';
import jksRaw from '#lib/program/jks.json?raw';

let jksMap: Map<number, string> | null = null;
const getJks = () => (jksMap ??= new Map((JSON.parse(jksRaw) as Jks[]).map((j) => [j.n, j.t])));
const ZMAZANA = 'Pieseň už nie je v spevníku', CUDZIA = 'Súkromná pieseň';

const popis = (p: Ulozeny, d: Den) => (p.typ === 'omsa' ? `${TYPY.omsa}, ${kedyJe(denSlavenia(p), p.cas)}` : `${denTyzdna(d.d)}${p.cas ? ` o ${p.cas}` : ''}, ${d.nazov}`).slice(0, 500);

/** A programme as its page and the editor show it. */
export interface Program extends Omit<Ulozeny, 'den' | 'polozky'> {
	id: number;
	name: string;
	den: Den;
	polozky: Polozka[];
	ownerId: number | null;
	owner: string | null;
}

/** A programme as this person may see it; null when there is none with that id. */
export function program(id: number, viewer: Viewer): Program | null {
	const p = programy().get(id), d = p && den(p.den);
	const b = p && one<{ name: string; owner_id: number | null; owner: string | null }>('SELECT b.name, b.owner_id, u.name AS owner FROM songbooks b LEFT JOIN users u ON u.id = b.owner_id WHERE b.id = ?', id);
	if (!p || !d || !b) return null;
	const ids = p.polozky.flatMap((x) => (x.druh === 'piesen' && x.id ? [x.id] : [])), keys = songbookKeys(id);
	const vidi = new Map(decorateIds(ids, viewer).map((s) => [s.id, s]));
	const tony = new Map((ids.length ? all<{ id: number; content: string }>(`SELECT id, content FROM songs WHERE id IN (${ids.join(',')})`) : []).map((r) => [r.id, slovenskaTonina(r.content)]));
	return {
		...p, id, name: b.name, den: d, ownerId: b.owner_id, owner: (b.owner ?? '').trim().split(/\s+/)[0] || null,
		polozky: p.polozky.map((x): Polozka => {
			if (x.druh === 'slovo') { const s = slovo(x.odkaz ?? ''); return { ...x, preco: [], ...(s ? { telo: s.telo } : {}) }; }
			if (x.druh !== 'piesen' || !x.id) return { ...x, preco: [], ...(x.druh === 'jks' || x.druh === 'prazdne' ? { mozno: true as const } : {}) };
			const s = vidi.get(x.id);
			if (!s) return { ...x, druh: 'prazdne', id: undefined, t: tony.has(x.id) ? CUDZIA : ZMAZANA, a: '', preco: [], mozno: true };
			const pk = tony.get(x.id) ?? null, k = keys[x.id] ?? pk;
			return { ...x, t: s.title, a: s.artist ?? '', preco: [], k, ...(k !== pk ? { pk } : {}), ...(s.needsReview ? { naKontrolu: true as const } : {}), mozno: true };
		})
	};
}

/** The coming days from the nearest one, then the past ones from the last. */
export function podlaDna(a: string, b: string): number {
	const teraz = dnes(), pride = a >= teraz;
	return pride !== (b >= teraz) ? (pride ? -1 : 1) : pride ? a.localeCompare(b) : b.localeCompare(a);
}

/** Every programme for the list on Prehľad, the next one first. */
export function zoznamProgramov() {
	const mena = new Map(all<{ id: number; name: string }>('SELECT id, name FROM songbooks WHERE public = 1').map((b) => [b.id, b.name]));
	return [...programy()].flatMap(([id, p]) => {
		const d = den(p.den);
		return d ? [{ id, name: mena.get(id) ?? '', typ: p.typ, d: denSlavenia(p), cas: p.cas ?? '', farba: d.farba, obsah: suhrn(p.polozky, p.typ) }] : [];
	}).sort((a, b) => podlaDna(a.d, b.d) || a.cas.localeCompare(b.cas) || b.id - a.id);
}

/** How many songbooks and programmes of this person each song is in; a programme counts twice, it was sung. */
function hravane(user: User, okrem?: number): Record<number, number> {
	const out: Record<number, number> = {}, p = programy();
	for (const b of all<{ id: number; songs: string }>('SELECT id, songs FROM songbooks WHERE owner_id = ?', user.id)) {
		if (b.id === okrem) continue;
		for (const id of new Set([...b.songs.matchAll(/-(\d+)(?=,|$)/g)].map((m) => Number(m[1])))) out[id] = (out[id] ?? 0) + (p.has(b.id) ? 2 : 1);
	}
	return out;
}

/** What the editor puts a programme together from, for this person. `id` is the programme being edited. */
export function prePripravu(user: User, id?: number) {
	const teraz = dnes(), od = plusDni(teraz, -60), po = plusDni(teraz, 400);
	const dni = dniMedzi(od, po), upravovany = id ? program(id, user) : null;
	// an old programme opens with its own day, also when the others start later
	if (upravovany && !dni.some((x) => klucDna(x) === klucDna(upravovany.den))) dni.push(upravovany.den);
	const inych = upravovany?.citaniaZ && den(upravovany.citaniaZ.replace(/:\d+$/, ''));
	if (inych && !dni.some((x) => klucDna(x) === klucDna(inych))) dni.push(inych);
	const minule: Minuly[] = [...programy()].filter(([i, p]) => i !== id && p.den >= plusDni(teraz, -130) && p.den <= po)
		.map(([i, p]) => ({ id: i, d: p.den.slice(0, 10), piesne: p.polozky.flatMap((x) => (x.druh === 'piesen' && x.id ? [x.id] : [])) }));
	const l: Piesen[] = piesne(user);
	// the readings of the saved day, when they are here; the editor asks for those of another day itself
	const kluce = upravovany ? [klucDna(upravovany.den), ...(upravovany.citaniaZ ? [upravovany.citaniaZ.replace(/:\d+$/, '')] : [])] : [];
	const citania = Object.fromEntries(kluce.flatMap((k) => { const tu = citaniaTu(k.slice(0, 10)); return tu ? [[k, naVyber(k, tu)]] : []; }));
	return { dnes: teraz, dni, minule, piesne: l, moje: hravane(user, id), preklady: preklady(), citania };
}

export interface ProgramEdit extends Ulozeny { tony: Record<number, string> }
const TON = /^[A-H](#|b|s)?m?$/;
const veta = (v: unknown, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/** The programme a form sent, checked; a sentence saying what is wrong otherwise. `id` is the programme being edited. */
export function cleanProgram(form: FormData, user: User, id?: number): ProgramEdit | string {
	const CELY = 'Program neprišiel celý, skús ho uložiť znova.';
	let raw: Record<string, unknown>;
	try {
		raw = JSON.parse(String(form.get('program') ?? ''));
	} catch {
		return CELY;
	}
	if (!raw || typeof raw !== 'object' || !jeKluc(TYPY, raw.typ) || !Array.isArray(raw.polozky)) return CELY;
	const typ = raw.typ, d = den(String(raw.den ?? ''));
	if (!d) return 'Taký deň v kalendári nie je.';
	if (typ === 'omsa' && !pravidla(d).omsa) return `${d.nazov}: v tento deň sa omša neslávi, program sa nedá uložiť.`;
	if (!raw.polozky.length) return 'Program je prázdny.';
	if (raw.polozky.length > 60) return 'Program má najviac 60 položiek.';
	const riadky = raw.polozky as Record<string, unknown>[], ids = riadky.filter((x) => x?.druh === 'piesen').map((x) => Math.trunc(Number(x.id))).filter((n) => n > 0);
	// a song that is already in the programme stays, also when this editor cannot see it
	const smu = new Set([...decorateIds(ids, user).map((s) => s.id), ...(id ? (programy().get(id)?.polozky ?? []).flatMap((x) => x.id ?? []) : [])]);
	const polozky: Ulozena[] = [], tony: Record<number, string> = {}, miesta = new Set<string>();
	for (const x of riadky) {
		const miesto = String(x?.miesto ?? '');
		if (!/^[a-z0-9_]{1,30}$/.test(miesto) || miesta.has(miesto)) return CELY;
		miesta.add(miesto);
		const spolu = { miesto, nazov: veta(x.nazov, 60), min: Math.min(120, Math.max(0, Math.trunc(Number(x.min)) || 0)) };
		const cislo = Math.trunc(Number(x.id)), t = veta(x.t, 200), a = veta(x.a, 200), zdroj = typeof x.zdroj === 'string' ? { zdroj: veta(x.zdroj, 80) } : {};
		if (x.druh === 'piesen') {
			if (!smu.has(cislo)) return `Pieseň „${t}“ už v spevníku nie je, vyber inú.`;
			polozky.push({ ...spolu, druh: 'piesen', id: cislo, t, a });
			if (typeof x.k === 'string' && typeof x.pk === 'string' && x.k !== x.pk && TON.test(x.k)) tony[cislo] = x.k;
		} else if (x.druh === 'jks') {
			const nazov = getJks().get(-cislo);
			if (!nazov) return `Číslo JKS ${-cislo} nepoznám.`;
			polozky.push({ ...spolu, druh: 'jks', id: cislo, t: nazov, a: `JKS ${-cislo}` });
		} else if (x.druh === 'modlitba') {
			if (!jeKluc(VSETKY_MODLITBY, x.modlitba)) return CELY;
			polozky.push({ ...spolu, druh: 'modlitba', modlitba: x.modlitba, t: VSETKY_MODLITBY[x.modlitba].t, ...(a ? { a } : {}) });
		} else if (x.druh === 'slovo') {
			const s = slovo(String(x.odkaz ?? '').slice(0, 200));
			if (!s) return `Text ${t || 'čítania'} sa nenašiel, vyber iný.`;
			polozky.push({ ...spolu, druh: 'slovo', odkaz: s.odkaz, t: s.t, a: s.a.slice(0, 200), ...zdroj });
		} else if (x.druh === 'vlastny') {
			polozky.push({ ...spolu, druh: 'vlastny', t: veta(x.t, 60), text: cistyText(x.text), ...(zdroj.zdroj ? zdroj : {}) });
		} else if (x.druh === 'text' || x.druh === 'ticho' || x.druh === 'prazdne') polozky.push({ ...spolu, druh: x.druh, t, a });
		else return CELY;
	}
	const dlzka = Number(raw.dlzka), omsa = typ === 'omsa', cas = String(raw.cas ?? ''), ordinar = String(raw.ordinar ?? '');
	const citaniaZ = /^(\d{4}-\d\d-\d\dv?):\d{1,2}$/.exec(String(raw.citaniaZ ?? ''));
	return {
		typ, den: klucDna(d), druh: raw.druh === 'jks' ? 'jks' : 'mladeznicke', dlzka: DLZKY[typ].includes(dlzka) ? dlzka : 60, tema: jeKluc(TEMY, raw.tema) ? raw.tema : '', ...(omsa && raw.texty === true ? { texty: true } : {}),
		...(/^([01]\d|2[0-3]):[0-5]\d$/.test(cas) ? { cas } : {}), ...(omsa && raw.predvecer === true && !d.vecer ? { predvecer: true as const } : {}), ...(omsa && citaniaZ && den(citaniaZ[1]) ? { citaniaZ: citaniaZ[0] } : {}),
		...(omsa && raw.podla && jeKluc(PODLA, raw.podla) ? { podla: raw.podla } : {}), ...(omsa && raw.podla === 'nalada' && jeKluc(NALADY, raw.nalada) ? { nalada: raw.nalada } : {}), ...(omsa && /^(zive|pokojne|a:[a-z0-9]{1,40})$/.test(ordinar) ? { ordinar } : {}),
		meno: veta(raw.meno, 120), polozky, tony
	};
}

/** Saves a programme; without an id it is a new one owned by the user. Returns its id. */
export function ulozProgram(user: User, { tony, ...p }: ProgramEdit, id?: number): number {
	const d = den(p.den)!;
	const chapters = p.polozky.flatMap((x) => (x.druh === 'piesen' && x.id ? [{ name: x.nazov.replace(/,/g, ''), songs: [x.id] }] : []));
	const kniha = saveSongbook(user, { name: p.meno || menoDna(p.typ, d), description: popis(p, d), chapters: chapters.length ? chapters : [{ name: '', songs: [] }] }, id);
	zapisProgram(kniha, p);
	replaceSongbookKeys(kniha, tony);
	return kniha;
}

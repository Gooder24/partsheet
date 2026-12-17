import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { all, dbFile, one } from './db.ts';
import { canEdit, type User } from './auth.ts';
import { jeDruh, type Druh, type Kam, type Vyber } from '#lib/spolocenstva.ts';

// Communities, the places they sing at and which songbook belongs where, in data/spolocenstva.json next to the
// database, which the sync rebuilds but never touches (as programy.json). A person can be in any number of
// communities, a community can sing at any number of places, and a place belongs to whoever set it up: anyone signed
// in may use any place. The screen of a place (`platno`, a code of lib/server/premietanie.ts) goes with the place,
// not with one device.
const file = path.join(path.dirname(dbFile), 'spolocenstva.json');

/** A member with an account has `id`, one written down by name only has `meno`. `spravca` runs the community. */
export type Clen = { id?: number; meno?: string; spravca: boolean };
export type Spolocenstvo = { id: number; meno: string; popis: string; clenovia: Clen[]; pozvanka: string; vytvoril: number; kedy: string };
export type Miesto = { id: number; meno: string; druh: Druh; adresa: string; platno: string | null; vytvoril: number; kedy: string };
type Zaradeny = { spolocenstvo: number; miesto: number | null };
type Subor = { spolocenstva: Spolocenstvo[]; miesta: Miesto[]; spevniky: Record<string, Zaradeny> };

const read = (): Subor => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { spolocenstva: [], miesta: [], spevniky: {} });
/** One change of the file: what `fn` did to it is written unless it throws or returns a sentence saying why not. */
function zmen<T>(fn: (s: Subor) => T): T {
	const s = read();
	const vysledok = fn(s);
	if (typeof vysledok !== 'string') {
		const tmp = `${file}.${process.pid}.tmp`;
		fs.writeFileSync(tmp, JSON.stringify(s, null, 2) + '\n');
		fs.renameSync(tmp, file);
	}
	return vysledok;
}
const now = () => new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Bratislava' });
const dalsie = (l: { id: number }[]) => Math.max(0, ...l.map((x) => x.id)) + 1;
const veta = (v: unknown, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const rovnake = (a: string, b: string) => a.localeCompare(b, 'sk', { sensitivity: 'base' }) === 0;
const podlaMena = (a: { meno: string }, b: { meno: string }) => a.meno.localeCompare(b.meno, 'sk', { numeric: true });

// ---- who may do what ----

export const jeClen = (s: Spolocenstvo, user: User | null) => !!user && s.clenovia.some((c) => c.id === user.id);
export const spravuje = (s: Spolocenstvo, user: User | null) => !!user && (user.admin || s.clenovia.some((c) => c.id === user.id && c.spravca));
/** A place is set up by whoever made it, by the admins, and by the communities that have a songbook there. */
export function upraviMiesto(m: Miesto, user: User | null): boolean {
	if (!user) return false;
	if (user.admin || m.vytvoril === user.id) return true;
	const s = read();
	return Object.values(s.spevniky).some((z) => z.miesto === m.id && s.spolocenstva.some((x) => x.id === z.spolocenstvo && jeClen(x, user)));
}
/** A songbook is changed by its owner, the admins, and every member of the community it belongs to. */
export function upraviSpevnik(user: User | null, ownerId: number | null, spevnik: number): boolean {
	if (canEdit(user, ownerId)) return true;
	if (!user) return false;
	const s = read(), z = s.spevniky[spevnik];
	return !!z && s.spolocenstva.some((x) => x.id === z.spolocenstvo && jeClen(x, user));
}
/** Taking a songbook off is for its owner, the admins and whoever runs its community. */
export function odstraniSpevnik(user: User | null, ownerId: number | null, spevnik: number): boolean {
	if (canEdit(user, ownerId)) return true;
	const s = read(), z = s.spevniky[spevnik];
	return !!z && s.spolocenstva.some((x) => x.id === z.spolocenstvo && spravuje(x, user));
}

// ---- reading ----

export const spolocenstvo = (id: number) => read().spolocenstva.find((x) => x.id === id) ?? null;
export const miesto = (id: number) => read().miesta.find((x) => x.id === id) ?? null;
export const miestoPlatna = (kod: string) => read().miesta.find((x) => x.platno === kod) ?? null;
export const podlaPozvanky = (kod: string) => (kod ? (read().spolocenstva.find((x) => x.pozvanka === kod) ?? null) : null);

/** Ids of the songbooks on the site among these. */
function naStranke(ids: number[]) {
	return new Map((ids.length ? all<{ id: number; name: string; modified: string }>(`SELECT id, name, modified FROM songbooks WHERE public = 1 AND id IN (${ids.join(',')})`) : []).map((b) => [b.id, b]));
}

/** Every community and place for the overview; `moje` says the person is a member. */
export function prehlad(user: User | null) {
	const s = read(), su = naStranke(Object.keys(s.spevniky).map(Number).filter(Number.isInteger));
	const zaradene = Object.entries(s.spevniky).filter(([id]) => su.has(Number(id))).map(([, z]) => z);
	return {
		spolocenstva: s.spolocenstva.map((x) => ({ id: x.id, meno: x.meno, popis: x.popis, ludi: x.clenovia.length, spevnikov: zaradene.filter((z) => z.spolocenstvo === x.id).length, moje: jeClen(x, user) }))
			.sort((a, b) => Number(b.moje) - Number(a.moje) || podlaMena(a, b)),
		miesta: s.miesta.map((m) => ({ id: m.id, meno: m.meno, druh: m.druh, adresa: m.adresa, spevnikov: zaradene.filter((z) => z.miesto === m.id).length })).sort(podlaMena)
	};
}

/** The songbooks of a community or of a place, each with the other side of its place, newest change first. */
export function spevnikyKde(kde: { spolocenstvo: number } | { miesto: number }) {
	const s = read();
	const l = Object.entries(s.spevniky).filter(([, z]) => ('miesto' in kde ? z.miesto === kde.miesto : z.spolocenstvo === kde.spolocenstvo));
	const su = naStranke(l.map(([id]) => Number(id)));
	return l.flatMap(([id, z]) => {
		const b = su.get(Number(id));
		return b ? [{ id: b.id, name: b.name, modified: b.modified, kam: kamZ(s, z)! }] : [];
	}).sort((a, b) => b.modified.localeCompare(a.modified) || b.id - a.id);
}

function kamZ(s: Subor, z: Zaradeny | undefined): Kam {
	const sp = z && s.spolocenstva.find((x) => x.id === z.spolocenstvo), m = z && s.miesta.find((x) => x.id === z.miesto);
	return sp ? { spolocenstvo: { id: sp.id, meno: sp.meno }, miesto: m ? { id: m.id, meno: m.meno } : null } : null;
}
export function kamPatri(spevnik: number): Kam {
	const s = read();
	return kamZ(s, s.spevniky[spevnik]);
}
/** The same for a whole list, with one read of the file. */
export function kamPatria(ids: number[]): Map<number, Kam> {
	const s = read();
	return new Map(ids.map((id) => [id, kamZ(s, s.spevniky[id])]));
}

/** What the screen of a place can be loaded with: what is sung there and what its communities carry with them. */
export function spevnikyPlatna(miestoId: number): number[] {
	const s = read();
	const tu = Object.entries(s.spevniky).filter(([, z]) => z.miesto === miestoId);
	const kto = new Set(tu.map(([, z]) => z.spolocenstvo));
	return [...tu, ...Object.entries(s.spevniky).filter(([, z]) => z.miesto === null && kto.has(z.spolocenstvo))].map(([id]) => Number(id));
}

/** What KdeAKto.svelte offers: the person's communities (an admin's are all) and every place. */
export function vyber(user: User, spevnik?: number): Vyber {
	const s = read(), z = spevnik ? s.spevniky[spevnik] : undefined;
	const moje = s.spolocenstva.filter((x) => jeClen(x, user) || (user.admin && z?.spolocenstvo === x.id)).sort(podlaMena);
	return {
		spolocenstva: moje.map(({ id, meno }) => ({ id, meno })), miesta: s.miesta.map(({ id, meno, druh }) => ({ id, meno, druh })).sort(podlaMena),
		spolocenstvo: z?.spolocenstvo ?? null, miesto: z?.miesto ?? null
	};
}

/** The people of a community by name, the ones who run it first. */
export function ludia(s: Spolocenstvo) {
	const ids = s.clenovia.flatMap((c) => c.id ?? []);
	const mena = new Map((ids.length ? all<{ id: number; username: string; name: string | null }>(`SELECT id, username, name FROM users WHERE id IN (${ids.join(',')})`) : []).map((u) => [u.id, u]));
	return s.clenovia.map((c, i) => ({ i, id: c.id ?? null, spravca: c.spravca, meno: c.id ? (mena.get(c.id)?.name || mena.get(c.id)?.username || 'zmazaný účet') : (c.meno ?? '') }))
		.sort((a, b) => Number(b.spravca) - Number(a.spravca) || podlaMena(a, b));
}

// ---- changing ----

function pridajSpolocenstvo(s: Subor, user: User, meno: string, popis = ''): Spolocenstvo | string {
	if (!meno) return 'Spoločenstvo potrebuje meno.';
	if (s.spolocenstva.some((x) => rovnake(x.meno, meno))) return `Spoločenstvo ${meno} už je. Vyber ho zo zoznamu, alebo si vypýtaj pozvánku.`;
	const nove = { id: dalsie(s.spolocenstva), meno, popis, clenovia: [{ id: user.id, spravca: true }], pozvanka: crypto.randomBytes(9).toString('base64url'), vytvoril: user.id, kedy: now() };
	s.spolocenstva.push(nove);
	return nove;
}
function pridajMiesto(s: Subor, user: User, meno: string, druh: unknown, adresa = ''): Miesto | string {
	if (!meno) return 'Miesto potrebuje meno.';
	if (s.miesta.some((x) => rovnake(x.meno, meno))) return `Miesto ${meno} už je, vyber ho zo zoznamu.`;
	const nove = { id: dalsie(s.miesta), meno, druh: jeDruh(druh) ? druh : 'kostol' as const, adresa, platno: null, vytvoril: user.id, kedy: now() };
	s.miesta.push(nove);
	return nove;
}
/** A new community run by whoever makes it; its id, or a sentence saying why not. */
export function zalozSpolocenstvo(user: User, meno: unknown, popis: unknown): number | string {
	return zmen((s) => { const x = pridajSpolocenstvo(s, user, veta(meno, 80), veta(popis, 300)); return typeof x === 'string' ? x : x.id; });
}
export function zalozMiesto(user: User, meno: unknown, druh: unknown, adresa: unknown): number | string {
	return zmen((s) => { const x = pridajMiesto(s, user, veta(meno, 80), druh, veta(adresa, 160)); return typeof x === 'string' ? x : x.id; });
}

const NIE = 'Toto môže len ten, kto spoločenstvo spravuje.';
/** A change of one community by whoever runs it. */
const vSpolocenstve = (id: number, user: User, fn: (x: Spolocenstvo, s: Subor) => string | void, smie = spravuje): string | null =>
	zmen((s) => {
		const x = s.spolocenstva.find((y) => y.id === id);
		return !x ? 'Také spoločenstvo nemáme.' : !smie(x, user) ? NIE : (fn(x, s) ?? null);
	});
const bezSpravcu = (x: Spolocenstvo) => (x.clenovia.some((c) => c.spravca) ? undefined : 'Spoločenstvo potrebuje aspoň jedného správcu s účtom. Najprv ho odovzdaj inému.');

export const upravSpolocenstvo = (id: number, user: User, meno: unknown, popis: unknown) => vSpolocenstve(id, user, (x, s) => {
	const m = veta(meno, 80);
	if (!m) return 'Spoločenstvo potrebuje meno.';
	if (s.spolocenstva.some((y) => y !== x && rovnake(y.meno, m))) return `Spoločenstvo ${m} už je.`;
	Object.assign(x, { meno: m, popis: veta(popis, 300) });
});
/** Adds someone by the name of their account, or just by name when they have none. */
export const pridajClena = (id: number, user: User, koho: unknown) => vSpolocenstve(id, user, (x) => {
	const meno = veta(koho, 80);
	if (!meno) return 'Napíš meno.';
	const ucet = one<{ id: number }>('SELECT id FROM users WHERE username = ? COLLATE NOCASE', meno);
	if (ucet ? x.clenovia.some((c) => c.id === ucet.id) : x.clenovia.some((c) => c.meno && rovnake(c.meno, meno))) return `${meno} v spoločenstve už je.`;
	if (x.clenovia.length >= 300) return 'Spoločenstvo má najviac 300 ľudí.';
	x.clenovia.push(ucet ? { id: ucet.id, spravca: false } : { meno, spravca: false });
});
/** `kto` is the place in the list together with the name shown there, so two people changing it at once never hit another row. */
export const odoberClena = (id: number, user: User, kto: number, meno: string) => vSpolocenstve(id, user, (x) => {
	if (ludia(x).find((c) => c.i === kto)?.meno !== meno) return 'Zoznam sa medzitým zmenil, skús to znova.';
	x.clenovia.splice(kto, 1);
	return bezSpravcu(x);
});
export const nastavSpravcu = (id: number, user: User, kto: number, meno: string, spravca: boolean) => vSpolocenstve(id, user, (x) => {
	const c = ludia(x).find((y) => y.i === kto);
	if (c?.meno !== meno) return 'Zoznam sa medzitým zmenil, skús to znova.';
	if (!c.id) return `${meno} nemá účet, spravovať nemôže. Pošli pozvánku.`;
	x.clenovia[kto].spravca = spravca;
	return bezSpravcu(x);
});
export const odist = (id: number, user: User) => vSpolocenstve(id, user, (x) => {
	x.clenovia = x.clenovia.filter((c) => c.id !== user.id);
	return bezSpravcu(x);
}, jeClen);
export const novaPozvanka = (id: number, user: User) => vSpolocenstve(id, user, (x) => void (x.pozvanka = crypto.randomBytes(9).toString('base64url')));
/** Joins by the invitation's link; the id of the community, null when the link is no longer good. */
export function prijmiPozvanku(kod: string, user: User): number | null {
	const s = podlaPozvanky(kod);
	if (!s) return null;
	if (!jeClen(s, user)) zmen((x) => void x.spolocenstva.find((y) => y.id === s.id)?.clenovia.push({ id: user.id, spravca: false }));
	return s.id;
}
/** Takes a community away; its songbooks stay with whoever made them, without a community. */
export const zrusSpolocenstvo = (id: number, user: User) => vSpolocenstve(id, user, (x, s) => {
	s.spolocenstva = s.spolocenstva.filter((y) => y !== x);
	for (const [k, z] of Object.entries(s.spevniky)) if (z.spolocenstvo === id) delete s.spevniky[k];
});

/** A change of one place by someone who may set it up (upraviMiesto, asked by the caller with the place it read). */
export const upravMiesto = (id: number, user: User, meno: unknown, druh: unknown, adresa: unknown): string | null => zmen((s) => {
	const x = s.miesta.find((y) => y.id === id), m = veta(meno, 80);
	if (!x) return 'Také miesto nemáme.';
	if (!upraviMiesto(x, user)) return 'Miesto nastavuje ten, kto ho založil, alebo spoločenstvo, ktoré tam spieva.';
	if (!m) return 'Miesto potrebuje meno.';
	if (s.miesta.some((y) => y !== x && rovnake(y.meno, m))) return `Miesto ${m} už je.`;
	Object.assign(x, { meno: m, druh: jeDruh(druh) ? druh : x.druh, adresa: veta(adresa, 160) });
	return null;
});
/** Takes a place away; its songbooks become portable. Only whoever made it, or an admin. */
export const zrusMiesto = (id: number, user: User): string | null => zmen((s) => {
	const x = s.miesta.find((y) => y.id === id);
	if (!x) return 'Také miesto nemáme.';
	if (!user.admin && x.vytvoril !== user.id) return 'Miesto zruší len ten, kto ho založil, alebo správca Partsheetu.';
	s.miesta = s.miesta.filter((y) => y !== x);
	for (const z of Object.values(s.spevniky)) if (z.miesto === id) z.miesto = null;
	return null;
});
export const nastavPlatno = (id: number, kod: string) => zmen((s) => { const x = s.miesta.find((y) => y.id === id); if (x) x.platno = kod; });

// ---- where a songbook goes, as the editors send it ----

export type KamPoslane = { spolocenstvo: number | { meno: string } | null; miesto: number | { meno: string; druh: unknown } | null };

/** The hidden field of KdeAKto.svelte, checked; a sentence saying what is missing otherwise. A new songbook needs a
 *  community (`stary` is an old one that may stay without); without a place it is portable. */
export function cleanKam(form: FormData, user: User, spevnik?: number): KamPoslane | string {
	const s = read(), bolo = spevnik ? s.spevniky[spevnik] : undefined;
	let raw: { spolocenstvo?: unknown; miesto?: unknown } = {};
	try { raw = JSON.parse(String(form.get('kam') ?? '{}')) ?? {}; } catch { return 'Spoločenstvo a miesto neprišli celé, skús uložiť znova.'; }
	const nove = (x: unknown) => (x && typeof x === 'object' && 'meno' in x ? veta(x.meno, 80) : '');
	let sp: KamPoslane['spolocenstvo'] = null, m: KamPoslane['miesto'] = null;
	if (typeof raw.spolocenstvo === 'number') {
		const x = s.spolocenstva.find((y) => y.id === raw.spolocenstvo);
		if (!x) return 'Také spoločenstvo už nemáme, vyber iné.';
		if (!jeClen(x, user) && !user.admin && bolo?.spolocenstvo !== x.id) return `V spoločenstve ${x.meno} nie si. Vypýtaj si pozvánku.`;
		sp = x.id;
	} else if (nove(raw.spolocenstvo)) {
		const meno = nove(raw.spolocenstvo);
		if (s.spolocenstva.some((x) => rovnake(x.meno, meno))) return `Spoločenstvo ${meno} už je. Vyber ho zo zoznamu, alebo si vypýtaj pozvánku.`;
		sp = { meno };
	}
	if (sp === null) return spevnik && !bolo ? { spolocenstvo: null, miesto: null } : 'Vyber spoločenstvo, alebo napíš meno nového.';
	if (typeof raw.miesto === 'number') {
		if (!s.miesta.some((x) => x.id === raw.miesto)) return 'Také miesto už nemáme, vyber iné.';
		m = raw.miesto;
	} else if (raw.miesto && typeof raw.miesto === 'object') {
		const meno = nove(raw.miesto);
		if (!meno) return 'Napíš meno nového miesta, alebo vyber Bez miesta.';
		if (s.miesta.some((x) => rovnake(x.meno, meno))) return `Miesto ${meno} už je, vyber ho zo zoznamu.`;
		m = { meno, druh: (raw.miesto as { druh?: unknown }).druh };
	}
	return { spolocenstvo: sp, miesto: m };
}
/** Puts a saved songbook where cleanKam said, making the new community and place on the way. */
export function ulozKam(user: User, kam: KamPoslane, spevnik: number) {
	zmen((s) => {
		if (kam.spolocenstvo === null) return void delete s.spevniky[spevnik];
		const sp = typeof kam.spolocenstvo === 'number' ? kam.spolocenstvo : pridajSpolocenstvo(s, user, kam.spolocenstvo.meno);
		const m = kam.miesto === null || typeof kam.miesto === 'number' ? kam.miesto : pridajMiesto(s, user, kam.miesto.meno, kam.miesto.druh);
		// cleanKam looked a moment ago: a name taken since then leaves the songbook where it was
		if (typeof sp === 'string' || typeof m === 'string') return;
		s.spevniky[spevnik] = { spolocenstvo: typeof sp === 'number' ? sp : sp.id, miesto: m === null || typeof m === 'number' ? m : m.id };
	});
}

import { all, inTransaction } from './db.ts';
import { now, subor } from './subor.ts';
import { hashPassword } from './heslo.ts';
import type { User } from './auth.ts';
import { jeNiekdeClen } from './spolocenstva.ts';
import { SITES } from '#lib/importSites.ts';

// Accounts people make themselves (/prihlasenie/novy), in data/ucty.json next to the database: the sync rebuilds the
// database and puts them back into its users (scripts/sync-live.mjs), as it does the songs of local-songs.json.
// Anyone on the internet can make one, so by itself it only adds songs and edits its own. What moves the projector or
// belongs to the choir opens once a community has its owner among its people (/pozvanka).
const PRVY = 1_000_001;
type Ucet = { id: number; username: string; hash: string; kedy: string };
const { read, write } = subor<Ucet[]>('ucty.json', [], 0o600);

const UCTOV_ZA_DEN = 100;
const rovnake = (a: string, b: string) => a.localeCompare(b, 'sk', { sensitivity: 'base' }) === 0;
const ciste = (meno: unknown) => String(meno ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();

/** Makes an account; its name to sign in with, or a sentence saying why not. */
export function zalozUcet(menoRaw: unknown, heslo: string): { username: string } | string {
	const username = ciste(menoRaw);
	if (username.length < 2 || username.length > 40) return 'Meno má mať 2 až 40 znakov.';
	if (!/^[\p{L}\p{N}][\p{L}\p{N} ._-]*$/u.test(username)) return 'V mene môžu byť písmená, číslice, medzera, bodka a pomlčka.';
	if (heslo.length < 8) return 'Heslo má mať aspoň 8 znakov.';
	if (heslo.length > 200) return 'Heslo má mať najviac 200 znakov.';
	const ucty = read(), kedy = now(), den = kedy.slice(0, 10);
	if (ucty.filter((u) => u.kedy.startsWith(den)).length >= UCTOV_ZA_DEN) return 'Dnes už pribudlo priveľa nových účtov. Skús to zajtra.';
	const vsetci = all<{ id: number; username: string; name: string }>('SELECT id, username, name FROM users');
	if ([...vsetci.flatMap((u) => [u.username, u.name]), ...ucty.map((u) => u.username)].some((m) => rovnake(m, username))) return `Meno ${username} už niekto má. Pridaj k nemu priezvisko alebo číslo.`;
	const id = Math.max(PRVY - 1, ...vsetci.map((u) => u.id), ...ucty.map((u) => u.id)) + 1, hash = hashPassword(heslo);
	inTransaction((db) => {
		db.prepare('INSERT INTO users (id, username, name, password_hash, created) VALUES (?, ?, ?, ?, ?)').run(id, username, username, hash, kedy);
		write([...ucty, { id, username, hash, kedy }]);
	});
	return { username };
}

/** The name as the account has it: a phone writes the first letter big, or small. Any other name comes back as typed. */
export function menoUctu(napisane: string): string {
	const m = ciste(napisane).toLowerCase();
	return all<{ username: string }>('SELECT username FROM users WHERE id >= ?', PRVY).find((u) => u.username.toLowerCase() === m)?.username ?? napisane;
}

/** An account someone made themselves that no community has taken in yet. */
export const jeNovy = (user: User | null) => !!user && user.id >= PRVY && !user.admin && !jeNiekdeClen(user);

/** Pages and their data where a new account is a visitor, by the route's id or its address: hooks.server.ts, /prihlasenie. */
export const LEN_CLENOVIA = /^\/(platno|premietanie|miesta|spolocenstva|manager|zoznam|biblia\.json|citania\.json)(\/|$)|\/slajdy$/;

// Reading a photo or a recording costs the machine that does it minutes, and a long paste holds the whole site up
const NA_UCET = 20, SPOLU = 80;
const dnes = { den: '', kolko: new Map<number, number>() };
/** One more song or import of a new account today; a sentence once there were too many. Others add as they like. */
export function dalsiPokus(user: User): string | null {
	if (!jeNovy(user)) return null;
	const den = now().slice(0, 10);
	if (dnes.den !== den) Object.assign(dnes, { den, kolko: new Map() });
	const moje = dnes.kolko.get(user.id) ?? 0;
	if (moje >= NA_UCET || [...dnes.kolko.values()].reduce((a, b) => a + b, 0) >= SPOLU) return 'Nové účty majú denný limit na pridávanie a dnes je už plný. Pokračuj zajtra, alebo si vypýtaj pozvánku do spoločenstva, potom limit nemáš.';
	dnes.kolko.set(user.id, moje + 1);
	return null;
}

/** Links a new account may import: the sites the import page lists, never an address of our own network. */
export function overenyOdkaz(url: string): boolean {
	try {
		const u = new URL(url), host = u.hostname.replace(/^(www|m)\./, '');
		return /^https?:$/.test(u.protocol) && !u.port && (host === 'youtu.be' || SITES.some((s) => new URL(s.url).hostname.replace(/^www\./, '') === host));
	} catch {
		return false;
	}
}

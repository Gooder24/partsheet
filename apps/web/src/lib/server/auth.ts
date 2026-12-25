import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { dbFile, one } from './db.ts';
import { isLocal, verifyPassword } from './heslo.ts';

// An account with a password kept here (lib/server/heslo.ts) signs in with it. Any other account signs in with its
// name and password from spevnik.mustangy.sk, which says yes or no. Then a signed cookie keeps you signed in.
const SITE = process.env.SPEVNIK_URL ?? 'https://spevnik.mustangy.sk';
export const COOKIE = 'ps_session';
// a year: someone who signs in once on a phone or computer stays signed in there
export const MAX_AGE = 60 * 60 * 24 * 365;

export type User = { id: number; username: string; name: string; admin: boolean };

// next to the database, made on first use; deleting it signs everyone out
const secretFile = path.join(path.dirname(dbFile), 'session-secret');
let secret: Buffer | null = null;
function key() {
	if (secret) return secret;
	if (!fs.existsSync(secretFile)) fs.writeFileSync(secretFile, crypto.randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' });
	return (secret = Buffer.from(fs.readFileSync(secretFile, 'utf8').trim(), 'hex'));
}
const sign = (payload: string) => crypto.createHmac('sha256', key()).update(payload).digest('base64url');

export function sessionValue(username: string) {
	const payload = `${Buffer.from(username).toString('base64url')}.${Math.floor(Date.now() / 1000) + MAX_AGE}`;
	return `${payload}.${sign(payload)}`;
}

export function userOf(value: string | undefined): User | null {
	const [name64, exp, mac] = value?.split('.') ?? [];
	if (!name64 || !exp || !mac) return null;
	// compared as bytes: a cookie may carry anything, and two strings of one length can differ in bytes
	const got = Buffer.from(mac);
	const want = Buffer.from(sign(`${name64}.${exp}`));
	if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return null;
	if (Number(exp) < Date.now() / 1000) return null;
	const u = one<{ id: number; username: string; name: string | null; is_admin: number }>(
		'SELECT id, username, name, is_admin FROM users WHERE username = ?', Buffer.from(name64, 'base64url').toString());
	return u ? { id: u.id, username: u.username, name: u.name || u.username, admin: !!u.is_admin } : null;
}

/** 'ok', 'wrong' (name or password), 'unknown' (signs in there, but has no account here yet) or 'down' (the old site did not answer). */
export async function checkPassword(username: string, password: string): Promise<'ok' | 'wrong' | 'unknown' | 'down'> {
	const local = one<{ password_hash: string | null }>('SELECT password_hash FROM users WHERE username = ?', username)?.password_hash;
	if (isLocal(local)) return verifyPassword(password, local) ? 'ok' : 'wrong';
	try {
		// the old site answers a right password with a redirect back to its settings, a wrong one with the form again
		const res = await fetch(`${SITE}/user_settings.php`, {
			method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(15_000),
			headers: { 'user-agent': 'Partsheet (partsheet.dvoriste.xyz)', 'content-type': 'application/x-www-form-urlencoded' },
			body: new URLSearchParams({ username, password, submit: 'Login' })
		});
		if (res.status >= 500) return 'down';
		if (res.status !== 302) return 'wrong';
	} catch {
		return 'down';
	}
	return one('SELECT 1 FROM users WHERE username = ?', username) ? 'ok' : 'unknown';
}

/** Admins edit every song, everyone else the songs they added. */
export const canEdit = (user: User | null, ownerId: number | null) => !!user && (user.admin || user.id === ownerId);

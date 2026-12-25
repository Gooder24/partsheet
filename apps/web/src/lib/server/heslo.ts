import crypto from 'node:crypto';

// Passwords kept here, in users.password_hash as `scrypt:<salt>:<hash>`. An account with such a hash signs in without
// spevnik.mustangy.sk; any other value (the old site's hashes from the dump, or '') still asks the old site.
// Set one with scripts/nastav-heslo.ts; an empty password_hash sends the account back to the old site.
const PREFIX = 'scrypt:';

export function hashPassword(password: string) {
	const salt = crypto.randomBytes(16);
	return `${PREFIX}${salt.toString('hex')}:${crypto.scryptSync(password, salt, 32).toString('hex')}`;
}

export const isLocal = (stored: string | null | undefined): stored is string => !!stored?.startsWith(PREFIX);

export function verifyPassword(password: string, stored: string) {
	const [salt, hash] = stored.slice(PREFIX.length).split(':');
	if (!salt || !hash) return false;
	const want = Buffer.from(hash, 'hex');
	const got = crypto.scryptSync(password, Buffer.from(salt, 'hex'), want.length);
	return got.length === want.length && crypto.timingSafeEqual(got, want);
}

import crypto from 'node:crypto';
import type { User } from './auth.ts';
import { now, subor } from './subor.ts';

// Tells a person's phones that projecting has started, so the plátno is one tap away on them (Web Push: Chrome and
// Firefox on Android, Safari on an iPhone from the home screen). The message carries nothing: the worker of the phone
// asks here, signed in, what it is about, so the services of Google, Apple and Mozilla never learn it.
// data/oznamenia.json next to the database: the key this site signs with and the phones that asked to be told.
type Phone = { endpoint: string; user: number; zariadenie: string; kedy: string };
type Kept = { kluc: { verejny: string; sukromny: crypto.JsonWebKey } | null; mobily: Phone[] };
const file = subor<Kept>('oznamenia.json', { kluc: null, mobily: [] });

// the server posts to the address the browser gave, so only the browsers' own services are taken
const SERVICES = /^https:\/\/([\w-]+\.)*(fcm\.googleapis\.com|push\.apple\.com|push\.services\.mozilla\.com|notify\.windows\.com)\//;
const PHONES_OF_ONE = 10;

function key() {
	const kept = file.read();
	if (!kept.kluc) {
		const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
		const jwk = privateKey.export({ format: 'jwk' });
		const point = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x!, 'base64url'), Buffer.from(jwk.y!, 'base64url')]);
		kept.kluc = { verejny: point.toString('base64url'), sukromny: jwk };
		file.write(kept);
	}
	return kept.kluc;
}
/** What a browser needs to know whose messages it takes. */
export const verejnyKluc = () => key().verejny;

export function zapniMobil(user: User, endpoint: unknown, zariadenie: unknown): boolean {
	if (typeof endpoint !== 'string' || endpoint.length > 1000 || !SERVICES.test(endpoint)) return false;
	key();
	const kept = file.read(), ine = kept.mobily.filter((m) => m.endpoint !== endpoint);
	const moje = ine.filter((m) => m.user === user.id).slice(-(PHONES_OF_ONE - 1));
	kept.mobily = [...ine.filter((m) => m.user !== user.id), ...moje, { endpoint, user: user.id, zariadenie: String(zariadenie ?? '').slice(0, 60), kedy: now() }];
	file.write(kept);
	return true;
}
export function vypniMobil(endpoint: unknown) {
	const kept = file.read(), ostane = kept.mobily.filter((m) => m.endpoint !== endpoint);
	if (ostane.length !== kept.mobily.length) file.write({ ...kept, mobily: ostane });
}

export type Oznamenie = { title: string; body: string; url: string };
// what each person was told last; a phone that asks later than the server started again gets the general words
const posledne = new Map<number, Oznamenie>();
export const oznameniePre = (user: User | null): Oznamenie =>
	(user && posledne.get(user.id)) || { title: 'Premietanie', body: 'Ťukni a ovládaj plátno z tohto mobilu.', url: '/premietanie' };

/** The signature that says the message is from this site (RFC 8292). */
export function podpis(endpoint: string, kluc = key(), teraz = Date.now()) {
	const part = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
	const body = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(teraz / 1000) + 12 * 3600, sub: 'mailto:admin@example.com' })}`;
	const sign = crypto.sign('sha256', Buffer.from(body), { key: crypto.createPrivateKey({ key: kluc.sukromny, format: 'jwk' }), dsaEncoding: 'ieee-p1363' });
	return `vapid t=${body}.${sign.toString('base64url')}, k=${kluc.verejny}`;
}

/** Tells the phones of a person, except the device `okrem` that it is about; resolves with how many took it. */
export async function oznam(userId: number, co: Oznamenie, okrem = '', posli: typeof fetch = fetch): Promise<number> {
	posledne.set(userId, co);
	const kam = file.look().mobily.filter((m) => m.user === userId && !(okrem && m.zariadenie === okrem));
	const vysledky = await Promise.all(kam.map(async ({ endpoint }) => {
		try {
			// after half an hour the news is old
			const res = await posli(endpoint, { method: 'POST', headers: { authorization: podpis(endpoint), ttl: '1800', urgency: 'high', 'content-length': '0' }, signal: AbortSignal.timeout(10_000) });
			// the phone no longer wants them
			if (res.status === 404 || res.status === 410) vypniMobil(endpoint);
			else if (!res.ok) console.log(`oznámenie: ${new URL(endpoint).host} odpovedal ${res.status}`);
			return res.ok;
		} catch (e) {
			console.log(`oznámenie: ${new URL(endpoint).host}: ${e instanceof Error ? e.message : e}`);
			return false;
		}
	}));
	return vysledky.filter(Boolean).length;
}

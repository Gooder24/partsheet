import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, expect, it } from 'vitest';
import type { User } from './auth.ts';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'partsheet-oznamenia-'));
process.env.PARTSHEET_DB = path.join(dir, 'test.sqlite');
new DatabaseSync(process.env.PARTSHEET_DB).close();
const { oznam, oznameniePre, podpis, verejnyKluc, zapniMobil } = await import('./oznamenia.ts');
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const user = (id: number) => ({ id, username: `u${id}`, name: `U${id}`, admin: false }) as unknown as User;
const co = { title: 'Premietaš: Kostol', body: '', url: '/premietanie/ABCDEF' };
const na = (x: string) => `https://fcm.googleapis.com/fcm/send/${x}`;

it('signs a message so that the service of the browser can check it by the key of the site', () => {
	const [, t, k] = podpis('https://web.push.apple.com/abc').match(/^vapid t=(.+), k=(.+)$/)!;
	expect(k).toBe(verejnyKluc());
	const [head, body, sign] = t.split('.'), point = Buffer.from(k, 'base64url');
	const key = crypto.createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: point.subarray(1, 33).toString('base64url'), y: point.subarray(33).toString('base64url') } });
	expect(crypto.verify('sha256', Buffer.from(`${head}.${body}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(sign, 'base64url'))).toBe(true);
	expect(JSON.parse(Buffer.from(body, 'base64url').toString()).aud).toBe('https://web.push.apple.com');
});

it('tells the phones of that person only, not the device it is about, and forgets one that is gone', async () => {
	expect(zapniMobil(user(1), na('mobil'), 'mobil')).toBe(true);
	expect(zapniMobil(user(1), na('stary'), 'stary')).toBe(true);
	expect(zapniMobil(user(1), na('notebook'), 'notebook')).toBe(true);
	expect(zapniMobil(user(2), na('cudzi'), 'cudzi')).toBe(true);
	for (const zla of ['http://127.0.0.1:22/', 'https://evil.example/fcm.googleapis.com/', 'https://fcm.googleapis.com.evil.example/', 5]) expect(zapniMobil(user(1), zla, 'x')).toBe(false);
	const kam: string[] = [];
	const posli = (async (url: string) => { kam.push(url); return new Response(null, { status: url.endsWith('stary') ? 410 : 201 }); }) as unknown as typeof fetch;
	expect(await oznam(1, co, 'notebook', posli)).toBe(1);
	expect(kam.sort()).toEqual([na('mobil'), na('stary')]);
	kam.length = 0;
	await oznam(1, co, 'notebook', posli);
	expect(kam).toEqual([na('mobil')]);
	expect(oznameniePre(user(1)).url).toBe('/premietanie/ABCDEF');
	expect(oznameniePre(user(2)).url).toBe('/premietanie');
});

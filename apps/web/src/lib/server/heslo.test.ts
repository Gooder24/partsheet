import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, describe, expect, it } from 'vitest';
import { hashPassword, isLocal, verifyPassword } from './heslo.ts';

// a stand-in for spevnik.mustangy.sk that accepts every password and counts how often it was asked
let asked = 0;
const oldSite = http.createServer((_req, res) => { asked++; res.writeHead(302, { location: '/user_settings.php' }).end(); });
await new Promise<void>((done) => oldSite.listen(0, '127.0.0.1', done));
process.env.SPEVNIK_URL = `http://127.0.0.1:${(oldSite.address() as { port: number }).port}`;

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'partsheet-heslo-'));
const db = new DatabaseSync(path.join(dir, 'test.sqlite'));
db.exec(fs.readFileSync(new URL('../../../../../scripts/schema.sql', import.meta.url), 'utf8'));
db.prepare('INSERT INTO users (username, name, password_hash, created) VALUES (?, ?, ?, ?), (?, ?, ?, ?)')
	.run('sloník', 'Sloník', hashPassword('správne heslo'), '', 'anna', 'Anna', 'a'.repeat(64), '');
db.close();
process.env.PARTSHEET_DB = path.join(dir, 'test.sqlite');
const { checkPassword } = await import('./auth.ts');
afterAll(() => { oldSite.close(); fs.rmSync(dir, { recursive: true, force: true }); });

describe('passwords kept here', () => {
	it('checks a password against its own hash only', () => {
		const stored = hashPassword('tajné');
		expect(isLocal(stored)).toBe(true);
		expect(verifyPassword('tajné', stored)).toBe(true);
		expect(verifyPassword('tajne', stored)).toBe(false);
		expect(hashPassword('tajné')).not.toBe(stored);
		expect(isLocal('a'.repeat(64))).toBe(false);
		expect(isLocal('')).toBe(false);
	});

	it('signs an account with its own password in without the old site', async () => {
		asked = 0;
		expect(await checkPassword('sloník', 'správne heslo')).toBe('ok');
		// the old site would say yes to anything, so a wrong password must be refused here
		expect(await checkPassword('sloník', 'zlé heslo')).toBe('wrong');
		expect(asked).toBe(0);
	});

	it('still asks the old site for an account from the dump', async () => {
		asked = 0;
		expect(await checkPassword('anna', 'hocičo')).toBe('ok');
		expect(asked).toBe(1);
	});
});

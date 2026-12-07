// node features/run.ts [name…]: the built app on a fresh sample database with one signed-in user, then every
// features/*.spec.ts (or the named ones) against it. Exits 1 when any fails. Runs in node 24 (the app and the sample
// database use node:sqlite, which bun lacks).
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const root = path.join(import.meta.dirname, '..');
const web = path.join(root, 'apps', 'web');
if (!fs.existsSync(path.join(web, 'build', 'index.js'))) {
	console.error('features: no build in apps/web/build, run `pnpm build` first');
	process.exit(1);
}
const wanted = process.argv.slice(2);
const specs = fs.readdirSync(import.meta.dirname).filter((f) => f.endsWith('.spec.ts') && (!wanted.length || wanted.includes(f.replace(/\.spec\.ts$/, ''))));
if (!specs.length) {
	console.error(`features: nothing to run for ${wanted.join(' ')}`);
	process.exit(1);
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'partsheet-features-'));
const out = path.join(root, 'overenie', 'features');
fs.mkdirSync(out, { recursive: true });
const db = path.join(dir, 'features.sqlite');
const built = spawnSync(process.execPath, [path.join(root, 'scripts', 'sample-db.mjs'), db], { stdio: 'inherit' });
if (built.status !== 0) process.exit(1);
const d = new DatabaseSync(db);
d.exec("INSERT INTO users (username, name, password_hash, created) VALUES ('tester', 'Tester', '', '2026-12-07')");
d.close();
// a session for tester, signed with this database's secret as lib/server/auth.ts signs one
const secret = crypto.randomBytes(32);
fs.writeFileSync(path.join(dir, 'session-secret'), secret.toString('hex'), { mode: 0o600 });
const payload = `${Buffer.from('tester').toString('base64url')}.${Math.floor(Date.now() / 1000) + 3600}`;
const cookie = `${payload}.${crypto.createHmac('sha256', secret).update(payload).digest('base64url')}`;

const port = await new Promise<number>((resolve) => {
	const s = net.createServer().listen(0, '127.0.0.1', () => {
		const a = s.address();
		s.close(() => resolve(typeof a === 'object' && a ? a.port : 0));
	});
});
const base = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, ['serve.js'], {
	cwd: web,
	// no recordings service: a run that needs one fails at once instead of waiting on asus
	env: { ...process.env, PARTSHEET_DB: db, PORT: String(port), HOST: '127.0.0.1', ORIGIN: base, PARTSHEET_AUDIO_URL: 'http://127.0.0.1:9' },
	stdio: ['ignore', 'ignore', 'inherit']
});
let failed = 0;
try {
	for (let i = 0; ; i++) {
		if (await fetch(base, { redirect: 'manual' }).then(() => true, () => false)) break;
		if (i > 100) throw new Error('the app did not start');
		await new Promise((r) => setTimeout(r, 100));
	}
	for (const spec of specs) {
		const r = spawnSync(process.execPath, [path.join(import.meta.dirname, spec)], { stdio: 'inherit', env: { ...process.env, PS_BASE: base, PS_COOKIE: cookie, PS_OUT: out } });
		console.log(`${r.status === 0 ? 'ok  ' : 'FAIL'} ${spec}`);
		if (r.status !== 0) failed++;
	}
} finally {
	server.kill();
	fs.rmSync(dir, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);

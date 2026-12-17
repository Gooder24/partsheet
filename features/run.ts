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
// kontrola.spec.ts: two of tester's songs wait for a check against their recording (words taken down from a video)
{
	const tester = (d.prepare("SELECT id FROM users WHERE username = 'tester'").get() as { id: number }).id;
	const tag = Number(d.prepare("INSERT INTO tags (name) VALUES ('overiť s nahrávkou')").run().lastInsertRowid);
	for (const [id, title, video] of [[990001, 'Bude to dobré', 'jqXM6yYy2T0'], [990002, 'Tráva', 'aaaaaaaaaaa']] as const) {
		d.prepare(`INSERT INTO songs (id, title, artist, owner_id, public, needs_review, youtube, created, modified, content, lyrics, views)
			VALUES (?, ?, 'Miro Jaroš', ?, 0, 1, ?, '2026-12-14', '2026-12-14', ?, ?, 0)`)
			.run(id, title, tester, `https://www.youtube.com/watch?v=${video}`, `1. Prvý riadok piesne ${title}`, `Prvý riadok piesne ${title}`);
		d.prepare('INSERT INTO song_tags (song_id, tag_id) VALUES (?, ?)').run(id, tag);
		d.prepare('INSERT INTO songs_fts (rowid, title, artist, lyrics) VALUES (?, ?, ?, ?)').run(id, title, 'Miro Jaroš', `Prvý riadok piesne ${title}`);
	}
}
// mazanie.spec.ts: tester's song made in Partsheet, to be deleted
{
	const tester = (d.prepare("SELECT id FROM users WHERE username = 'tester'").get() as { id: number }).id;
	d.prepare(`INSERT INTO songs (id, title, artist, owner_id, public, needs_review, created, modified, content, lyrics, views)
		VALUES (990010, 'Na vymazanie', 'Tester', ?, 1, 0, '2026-12-14', '2026-12-14', '1. Riadok na vymazanie', 'Riadok na vymazanie', 0)`).run(tester);
	d.prepare('INSERT INTO songs_fts (rowid, title, artist, lyrics) VALUES (?, ?, ?, ?)').run(990010, 'Na vymazanie', 'Tester', 'Riadok na vymazanie');
	// and one of tester's songs from spevnik.mustangy.sk, which Partsheet does not delete; carries a non-YouTube link as real songs do
	d.prepare(`INSERT INTO songs (id, title, artist, owner_id, public, needs_review, youtube, created, modified, content, lyrics, views)
		VALUES (89999, 'Zo starého spevníka', 'Tester', ?, 1, 0, 'http://www.mladeznickyspevnik.sk/song/show?songId=78', '2026-12-14', '2026-12-14', '1. Starý riadok', 'Starý riadok', 0)`).run(tester);
}
// premietanie.spec.ts: a songbook with a song that has a repeated refrain, an interlude and a bridge
{
	const tester = (d.prepare("SELECT id FROM users WHERE username = 'tester'").get() as { id: number }).id;
	const first = ['Intro: C G Am F', '', '1. C          G', 'Prvá sloha ide takto', 'Am         F', 'a má aj druhý riadok', '', '®: C       G', 'Toto je refrén piesne',
		'Am      F', 'spievame ho všetci', '', '2. Druhá sloha ide inak', 'aj ona má druhý riadok', '®:', '', 'Medzihra: C G', '', 'B: Toto je bridge', 'len raz za pieseň', '®:'].join('\n');
	for (const [id, title, content] of [[990020, 'Premietaná', first], [990021, 'Záverečná', '1. Posledná pieseň omše\nmá jednu slohu']] as const) {
		d.prepare(`INSERT INTO songs (id, title, artist, owner_id, public, needs_review, created, modified, content, lyrics, views)
			VALUES (?, ?, 'Tester', ?, 1, 0, '2026-12-15', '2026-12-15', ?, ?, 0)`).run(id, title, tester, content, content);
		d.prepare('INSERT INTO songs_fts (rowid, title, artist, lyrics) VALUES (?, ?, ?, ?)').run(id, title, 'Tester', content);
	}
	d.prepare(`INSERT INTO songbooks (id, name, description, owner_id, public, created, modified, categories, songs, song_count)
		VALUES (9901, 'Omša na skúšku', '', ?, 1, '2026-12-15', '2026-12-15', '1-Omša', '1-990020,1-990021,', 2)`).run(tester);
}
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

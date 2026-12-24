// PARTSHEET_DB=<db> node scripts/smoke.mjs
// Starts the built app (apps/web/build, from `pnpm build`) on that database and checks that every mode serves.
// SERVER=node (default) runs `node build`; SERVER=rust runs the binary (PARTSHEET_RUST or apps/server/target/release/partsheet-server).
// Both read the same environment. Pages are checked through their data (__data.json, devalue), not through their HTML,
// because the Rust server sends the shell and the data and leaves the page to the browser.
// CI runs it on the sample database (scripts/sample-db.mjs); the checks below name songs from that dump.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import net from 'node:net';
import path from 'node:path';

if (!process.env.PARTSHEET_DB) {
  console.error('PARTSHEET_DB must point at a database, e.g. one from scripts/sample-db.mjs');
  process.exit(1);
}
const root = path.join(import.meta.dirname, '..');
const web = path.join(root, 'apps', 'web');
const { unflatten } = createRequire(path.join(web, 'package.json'))('devalue');
const kind = process.env.SERVER ?? 'node';
if (kind !== 'node' && kind !== 'rust') {
  console.error(`SERVER must be node or rust, not ${kind}`);
  process.exit(1);
}
const port = await new Promise((resolve) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => {
    const { port } = s.address();
    s.close(() => resolve(port));
  });
});
// no ORIGIN: the proxy check below needs the adapter's default (plain http behind a proxy is sent to https)
const env = { ...process.env, PORT: String(port), HOST: '127.0.0.1' };
const server = kind === 'node'
  ? spawn(process.execPath, ['build'], { cwd: web, env, stdio: ['ignore', 'inherit', 'inherit'] })
  : spawn(process.env.PARTSHEET_RUST ?? path.join(root, 'apps', 'server', 'target', 'release', 'partsheet-server'), [], { cwd: web, env, stdio: ['ignore', 'inherit', 'inherit'] });
let exited = null;
server.on('exit', (code) => { exited = code; });

const get = (p, headers = {}) => fetch(`http://127.0.0.1:${port}${p}`, { redirect: 'manual', headers });
/** The page's data: what the browser gets from __data.json, decoded. */
const data = async (p) => {
  const [where, query] = p.split('?');
  const r = await get(`${where}/__data.json${query ? `?${query}` : ''}`);
  assert.equal(r.status, 200, `${p} data answered ${r.status}`);
  const j = await r.json();
  const node = j.nodes.at(-1);
  assert.notEqual(node.type, 'error', `${p} data failed: ${JSON.stringify(node.error)}`);
  return unflatten(node.data);
};
const json = async (p) => {
  const r = await get(p);
  assert.equal(r.status, 200, `${p} answered ${r.status}`);
  return r.json();
};
const page = async (p, status = 200) => {
  const r = await get(p);
  assert.equal(r.status, status, `${p} answered ${r.status}`);
  return r;
};

const checks = {
  '/ opens Akordy the first time': async () => {
    const r = await get('/');
    assert.equal(r.status, 307);
    assert.equal(r.headers.get('location'), '/chords');
  },
  'Akordy lists the songs': async () => {
    const lib = await json('/library.json');
    const titles = lib.songs.map((s) => s.title);
    assert.ok(titles.includes('Ruty šuty'));
    assert.ok(titles.includes('Bez účtu'));
  },
  'search finds a song without its diacritics and leaves the rest out': async () => {
    const lib = await json('/library.json?q=suty');
    const titles = lib.songs.map((s) => s.title);
    assert.ok(titles.includes('Ruty šuty'));
    assert.ok(!titles.includes('Bez účtu'));
  },
  'Noty serves': () => page('/notes'),
  'a song page shows the song': async () => assert.equal((await data('/chords/song/84')).song.title, 'Ruty šuty'),
  'a missing song is a 404': () => page('/chords/song/999', 404),
  'Spevníky lists the songbooks': async () => assert.match(JSON.stringify(await data('/manager')), /Tábor 2026/),
  'Zoznam opens for a visitor, also with filters and before its first sync': async () => {
    await page('/zoznam');
    const filtered = await data('/zoznam?q=nic&stav=plan&playlist=oba&strana=9');
    assert.match(JSON.stringify(filtered), /"nic"/);
  },
  'plain http behind the proxy is sent to https': async () => {
    const r = await get('/chords', { 'x-forwarded-proto': 'http' });
    assert.equal(r.status, 301);
    assert.match(r.headers.get('location') ?? '', /^https:/);
  },
};

let failed = 0;
try {
  for (let deadline = Date.now() + 15_000; ; ) {
    if (exited !== null) throw new Error(`the server exited with code ${exited}`);
    if (Date.now() > deadline) throw new Error('the server did not answer within 15 s');
    try { await get('/chords'); break; } catch { await new Promise((r) => setTimeout(r, 200)); }
  }
  for (const [name, check] of Object.entries(checks)) {
    try {
      await check();
      console.log(`ok   ${name}`);
    } catch (e) {
      failed++;
      console.log(`FAIL ${name}: ${e.message}`);
    }
  }
} finally {
  server.kill();
}
process.exit(failed ? 1 : 0);

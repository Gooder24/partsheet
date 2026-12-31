// PARTSHEET_DB=<db> node scripts/smoke.mjs
// Starts the built app (apps/web/build, from `pnpm build`) on that database and checks that every mode serves.
// CI runs it on the sample database (scripts/sample-db.mjs); the checks below name songs from that dump.
// VITE_WEB says which site the build is, as for the build itself.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { isBuiltin } from 'node:module';
import net from 'node:net';
import path from 'node:path';

if (!process.env.PARTSHEET_DB) {
  console.error('PARTSHEET_DB must point at a database, e.g. one from scripts/sample-db.mjs');
  process.exit(1);
}
const port = await new Promise((resolve) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => {
    const { port } = s.address();
    s.close(() => resolve(port));
  });
});
// the server the site runs on has nothing installed beside the build: a package the build only names is a page that fails there
const chunks = path.join(import.meta.dirname, '..', 'apps', 'web', 'build');
const outside = fs.readdirSync(chunks, { recursive: true }).filter((f) => f.endsWith('.js') && !f.startsWith('client'))
  .flatMap((f) => [...fs.readFileSync(path.join(chunks, f), 'utf8').matchAll(/^(?:import|export)\b(?:[^'"\n]*\bfrom)?\s*["']([^'"]+)["'];?$/gm)].map((m) => m[1]).filter((m) => !/^[./#]/.test(m) && !isBuiltin(m)).map((m) => `${f}: ${m}`));
assert.deepEqual(outside, [], 'the build needs packages that are not in it (devDependencies are built in, dependencies are not)');
const server = spawn(process.execPath, ['build'], {
  cwd: path.join(import.meta.dirname, '..', 'apps', 'web'),
  env: { ...process.env, PORT: String(port), HOST: '127.0.0.1' },
  stdio: ['ignore', 'inherit', 'inherit'],
});
let exited = null;
server.on('exit', (code) => { exited = code; });

const get = (p, headers = {}) => fetch(`http://127.0.0.1:${port}${p}`, { redirect: 'manual', headers });
const page = async (p, status = 200) => {
  const r = await get(p);
  assert.equal(r.status, status, `${p} answered ${r.status}`);
  return r.text();
};

// parodie.dvoriste.xyz: chords, notes and songbooks are for someone signed in (hooks.server.ts)
const texty = process.env.VITE_WEB === 'parodie';
const first = texty ? '/lyrics' : '/chords';
const checks = {
  [`/ opens ${first} the first time`]: async () => {
    const r = await get('/');
    assert.equal(r.status, 307);
    assert.equal(r.headers.get('location'), first);
  },
  'the library lists the songs': async () => {
    const html = await page(first);
    assert.match(html, /Ruty šuty/);
    assert.match(html, /Bez účtu/);
  },
  'search finds a song without its diacritics and leaves the rest out': async () => {
    const html = await page('/lyrics?q=suty');
    assert.match(html, /Ruty šuty/);
    assert.doesNotMatch(html, /Bez účtu/);
  },
  'a song page shows the song': async () => assert.match(await page(`${first}/song/84`), /Ruty šuty/),
  'a missing song is a 404': () => page(`${first}/song/999`, 404),
  ...(texty ? {
    'a visitor is sent from Akordy, Noty and Spevníky to Texty': async () => {
      for (const [from, to] of [['/chords', '/lyrics'], ['/notes', '/lyrics'], ['/manager', '/lyrics'], ['/chords/song/84', '/lyrics/song/84']]) {
        const r = await get(from);
        assert.equal(r.status, 302, from);
        assert.equal(r.headers.get('location'), to);
      }
    },
  } : {
    'Noty serves': () => page('/notes'),
    'Spevníky lists the songbooks': async () => assert.match(await page('/manager'), /Tábor 2026/),
  }),
  ...(process.env.VITE_WEB === 'general' ? {} : {
    'Zoznam opens for a visitor, also with filters and before its first sync': async () => {
      assert.match(await page('/zoznam'), /Prihlás sa/);
      assert.match(await page('/zoznam?q=nic&stav=plan&playlist=oba&strana=9'), /aria-current/);
    },
  }),
  'plain http behind the proxy is sent to https': async () => {
    const r = await get('/chords', { 'x-forwarded-proto': 'http' });
    assert.equal(r.status, 301);
    assert.match(r.headers.get('location') ?? '', /^https:/);
  },
  // (without ORIGIN the built server takes itself for https, so the form's origin says so)
  // the last one: an open plátno must not hold the server when it is told to stop, or a deploy takes the site down for long
  'a plátno connects over a WebSocket and the server still stops at once': async () => {
    const { kod } = await (await fetch(`http://127.0.0.1:${port}/platno`, { method: 'POST', headers: { origin: `https://127.0.0.1:${port}` } })).json();
    const socket = net.connect(port, '127.0.0.1');
    socket.on('error', () => {});
    socket.write([`GET /platno/${kod}/ws?ako=platno HTTP/1.1`, `Host: 127.0.0.1:${port}`, `Origin: http://127.0.0.1:${port}`, 'Upgrade: websocket',
      'Connection: Upgrade', 'Sec-WebSocket-Version: 13', 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==', '', ''].join('\r\n'));
    let got = '';
    socket.on('data', (d) => { got += d.toString('latin1'); });
    for (let i = 0; i < 50 && !got.includes('"rev"'); i++) await new Promise((r) => setTimeout(r, 100));
    assert.match(got, /^HTTP\/1\.1 101 [^]*"rev"/);
    server.kill('SIGTERM');
    for (let i = 0; i < 80 && exited === null && server.signalCode === null; i++) await new Promise((r) => setTimeout(r, 100));
    const stopped = exited !== null || server.signalCode !== null;
    socket.destroy();
    assert.ok(stopped, 'the server did not stop within 8 s');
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

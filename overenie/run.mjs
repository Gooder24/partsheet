import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { isChordLine } from '../packages/engine/src/chords.js';
import { wrapSheet } from '../apps/web/src/lib/fit.ts';

const require = createRequire(import.meta.url);
const { webkit, chromium, devices } = require(process.env.PLAYWRIGHT_MODULE || '/home/dell-latitude-e5440/songbook/bench/node_modules/playwright-core');
const base = process.env.PARTSHEET_URL || 'https://partsheet.dvoriste.xyz';
const dir = new URL('./2026-11-05/', import.meta.url).pathname;
mkdirSync(dir, { recursive: true });
const db = new DatabaseSync(new URL('../data/duchovne.sqlite', import.meta.url).pathname, { readOnly: true });
const songs = db.prepare('select id,title,content from songs').all();
const byId = new Map(songs.map(s => [s.id, s]));
const compact = text => text.replace(/\s/g, '');
// Wrapping interleaves chord/lyric fragments, so compare the character inventory
// for conservation and use the separate anchor checks to verify their positions.
const characters = text => [...compact(text)].sort().join('');
const results = [];
const check = async (name, run) => {
  try { const evidence = await run(); results.push({ name, status: 'prešlo', ...evidence }); console.log('PASS', name); }
  catch (e) { results.push({ name, status: 'neprešlo', error: e.stack }); console.error('FAIL', name, e.message); }
};
const measure = page => page.locator('.song-page pre').evaluate(pre => ({
  font: parseFloat(getComputedStyle(pre).fontSize), width: pre.clientWidth, scroll: pre.scrollWidth,
  page: document.documentElement.scrollWidth, viewport: innerWidth,
  text: pre.textContent, chords: [...pre.querySelectorAll('b')].map(b => b.textContent)
}));
const fits = m => m.width > 0 && m.scroll <= m.width + 1 && m.page <= m.viewport;
const ready = async page => {
  await page.locator('.song-page pre').waitFor();
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => {
    const pre = document.querySelector('.song-page pre');
    return pre && pre.scrollWidth <= pre.clientWidth + 1;
  });
};
const anchors = (text, chord) => [...chord.matchAll(/\S+/g)].map(m => [m[0], text[m.index] ?? ' ']);
const expectedMestoAnchors = () => {
  const lines = byId.get(100113).content.split('\n');
  return lines.flatMap((line, i) => /^D(?:\s|$)/.test(line) ? anchors(lines[i - 1], line) : []);
};
const assertMesto = text => {
  const lines = text.trimEnd().split('\n');
  const actual = lines.flatMap((line, i) => isChordLine(line) ? anchors(lines[i - 1] ?? '', line) : []);
  assert.deepEqual(actual, expectedMestoAnchors(), 'Každý akord musí zostať pod pôvodným znakom textu');
};
const assertSvetlo = text => {
  const source = byId.get(100211).content.split('\n');
  const expected = source.flatMap((line, i) => isChordLine(line) ? anchors(source[i + 1] ?? '', line) : []);
  const lines = text.trimEnd().split('\n');
  const actual = lines.flatMap((line, i) => isChordLine(line) ? anchors(lines[i + 1] ?? '', line) : []);
  assert.deepEqual(actual, expected, 'Hymna je poznámka; akordy musia byť nad pôvodnými znakmi slov');
};
await check('Celá databáza: šírka a zachovanie znakov', async () => {
  let count = 0;
  for (const song of songs) for (const width of [20, 33, 40, 57, 80]) {
    const out = wrapSheet(song.content, width, isChordLine);
    assert.ok(out.every(line => [...line].length <= width), `šírka: ${song.id}, ${width}`);
    assert.equal(characters(out.join('')), characters(song.content), `stratené znaky: ${song.id}, ${width}`);
    count++;
  }
  return { detail: `${songs.length} piesní, ${count} kombinácií; bez stratených znakov` };
});
for (const [engine, browserType, launch] of [['webkit', webkit, {}], ['chromium', chromium, { executablePath: '/usr/bin/chromium' }]]) {
  const browser = await browserType.launch({ headless: true, ...launch });
  try {
    for (const [orientation, device] of [['portrait', 'iPhone 15'], ['landscape', 'iPhone 15 landscape']]) {
      const ctx = await browser.newContext({ ...devices[device], serviceWorkers: 'block' });
      const page = await ctx.newPage();
      for (const id of [100113, 100211, 501, 151]) await check(`${engine} ${orientation}: ${id}`, async () => {
        await page.goto(`${base}/chords/song/${id}`);
        await ready(page);
        const m = await measure(page);
        assert.ok(fits(m), JSON.stringify(m));
        assert.equal(characters(m.text), characters(byId.get(id).content));
        if (id === 100113) { assertMesto(m.text); assert.ok(m.chords.some(c => c.includes('D5#'))); }
        if (id === 100211) { assertSvetlo(m.text); assert.ok(m.chords.some(c => c.includes('E(sus4)'))); }
        const screenshot = `${engine}-${orientation}-${id}.png`;
        await page.screenshot({ path: dir + screenshot, fullPage: true });
        return { screenshot, detail: `písmo ${m.font}px; riadok ${m.scroll}/${m.width}px; stránka ${m.page}/${m.viewport}px; všetky znaky zachované` };
      });
      await ctx.close();
    }
    await check(`${engine}: Aa, veľkosť, otočenie, obnovenie, transpozícia`, async () => {
      const ctx = await browser.newContext({ ...devices['iPhone 15'], serviceWorkers: 'block', recordVideo: { dir: dir + 'video', size: { width: 393, height: 852 } } });
      const page = await ctx.newPage();
      try {
        await page.goto(`${base}/chords/song/100113`);
        await ready(page);
        await page.getByRole('button', { name: 'Aa', exact: true }).click();
        const toggle = page.getByRole('checkbox', { name: /Dlhé riadky/ });
        await toggle.uncheck();
        await page.waitForFunction(() => getComputedStyle(document.querySelector('.song-page pre')).fontSize === '17px');
        let m = await measure(page);
        assert.ok(m.scroll > m.width + 50);
        assert.equal(compact(m.text), compact(byId.get(100113).content));
        assert.equal(m.page, m.viewport);
        await page.locator('.song-page pre').evaluate(pre => pre.scrollLeft = 100);
        assert.ok(await page.locator('.song-page pre').evaluate(pre => pre.scrollLeft > 0));
        await toggle.check();
        await ready(page);
        assertMesto((await measure(page)).text);
        await page.getByRole('button', { name: 'Väčšie písmo', exact: true }).click();
        await ready(page);
        m = await measure(page);
        assert.ok(fits(m));
        assert.ok(m.font > 12.75);
        await page.setViewportSize({ width: 734, height: 393 });
        await ready(page);
        assert.ok(fits(await measure(page)));
        await page.reload();
        await ready(page);
        assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('partsheet.prefs')).textScale), 1.15);
        await page.getByRole('button', { name: 'O poltón vyššie', exact: true }).click();
        await page.waitForFunction(() => document.querySelector('.song-page pre').textContent.includes('D#5#'));
        m = await measure(page);
        assert.ok(fits(m));
        const lyrics = text => text.split('\n').filter(l => !isChordLine(l)).join('');
        assert.equal(compact(lyrics(m.text)), compact(lyrics(byId.get(100113).content)));
        await page.getByRole('button', { name: 'Pôvodná', exact: true }).click();
        await ready(page);
        assertMesto((await measure(page)).text);
        const screenshot = `${engine}-settings.png`;
        await page.screenshot({ path: dir + screenshot, fullPage: true });
        const video = await page.video().path();
        return { screenshot, video: video.slice(dir.length), detail: 'Zapnúť/vypnúť, posun riadku, väčšie písmo, otočenie, reload a transpozícia prešli.' };
      } finally { await ctx.close(); }
    });
  } finally { await browser.close(); }
}
const escape = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
writeFileSync(dir + 'results.json', JSON.stringify({ base, testedAt: new Date().toISOString(), results }, null, 2));
writeFileSync(dir + 'index.html', `<!doctype html><html lang="sk"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Partsheet – overenie dlhých riadkov</title><style>body{font:16px system-ui;margin:24px;max-width:1100px}table{border-collapse:collapse;width:100%}td,th{text-align:left;padding:12px;border-bottom:1px solid #ccc;vertical-align:top}img{max-width:240px;max-height:300px;object-fit:contain;object-position:top}pre{white-space:pre-wrap}video{max-width:240px}</style><h1>Partsheet: dlhé riadky</h1><p>${escape(base)} · ${escape(new Date().toISOString())}</p><p>Spustiť: <code>bash overenie/run.sh</code>. WebKit simuluje jadro Safari, test nebežal na fyzickom iPhone.</p><p><a href="tests.log">Testy</a> · <a href="types.log">Kontrola typov</a> · <a href="build.log">Produkčný build</a> · <a href="results.json">Strojové výsledky</a></p><table><tr><th>Kontrola</th><th>Výsledok</th><th>Dôkaz</th></tr>${results.map(r => `<tr><td>${escape(r.name)}</td><td>${escape(r.status)}<p>${escape(r.detail)}</p><pre>${escape(r.error)}</pre></td><td>${r.screenshot ? `<a href="${r.screenshot}"><img src="${r.screenshot}" loading="lazy"></a>` : ''}${r.video ? `<p><a href="${r.video}">Video</a></p>` : ''}</td></tr>`).join('')}</table></html>`);
assert.ok(results.every(r => r.status === 'prešlo'), 'Niektoré kontroly zlyhali, pozri results.json');

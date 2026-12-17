// features/uprava.md in a browser. Run through features/run.ts, which seeds song 89999 („Zo starého spevníka“)
// with a non-YouTube reference link (http://www.mladeznickyspevnik.sk/song/show?songId=78).
import path from 'node:path';
import { chromium } from 'playwright-core';

const base = process.env.PS_BASE!;
const out = process.env.PS_OUT!;
const ok = (cond: unknown, what: string) => {
	if (!cond) throw new Error(what);
};

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? '/usr/bin/chromium' });
try {
	const ctx = await browser.newContext({ viewport: { width: 1280, height: 640 } });
	await ctx.addCookies([{ name: 'ps_session', value: process.env.PS_COOKIE!, url: base }]);
	const p = await ctx.newPage();
	const errors: string[] = [];
	p.on('pageerror', (e) => errors.push(String(e)));

	// 1. A song from spevnik.mustangy.sk with a non-YouTube link saves cleanly
	await p.goto(`${base}/chords/song/89999/upravit`);
	const text = p.getByLabel('Text s akordmi');
	await text.waitFor();
	await text.fill('C       G\n1. Opravený riadok piesne');
	await p.getByRole('button', { name: /^Uložiť/ }).click();
	await p.waitForURL((u) => u.pathname === '/chords/song/89999');
	await p.getByText('Opravený riadok piesne').waitFor();
	const linkHref = await p.getByRole('link', { name: 'Pozrieť na YouTube' }).getAttribute('href');
	ok(linkHref === 'http://www.mladeznickyspevnik.sk/song/show?songId=78', `odkaz sa zmenil: ${linkHref}`);

	// 2. When a save fails while scrolled to the top of the editor, the error stays visible in the sticky save bar
	await p.goto(`${base}/chords/song/89999/upravit`);
	await p.getByLabel('YouTube').fill('nieco-neplatne');
	await p.evaluate(() => window.scrollTo(0, 0));
	await p.getByRole('button', { name: /^Uložiť/ }).click();
	const alert = p.getByRole('alert');
	await alert.waitFor();
	const box = await alert.boundingBox();
	ok(box && box.y >= 0 && box.y + box.height <= 640, `chyba mimo obrazovky: ${JSON.stringify(box)}`);
	await p.screenshot({ path: path.join(out, 'uprava-chyba.png') });

	ok(!errors.length, `chyby na stránke: ${errors.join('; ')}`);
} finally {
	await browser.close();
}

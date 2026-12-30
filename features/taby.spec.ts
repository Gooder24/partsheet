// features/taby.md in a browser. Run through features/run.ts, which gives song 990020 a tune.
import path from 'node:path';
import { chromium } from 'playwright-core';
import { base, ok, out, rovne } from './check.ts';

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? '/usr/bin/chromium' });
try {
	const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
	const p = await ctx.newPage();
	const errors: string[] = [];
	p.on('pageerror', (e) => errors.push(String(e)));
	await p.goto(`${base}/notes/song/990020`);
	const melody = () => p.locator('.taby .fret.melody').allTextContents();
	const all = () => p.locator('.taby .fret').count();

	await p.getByRole('button', { name: 'gitara' }).click();
	await p.getByRole('button', { name: 'len melódia' }).click();
	await p.locator('.taby svg').first().waitFor();
	const tune = await melody();
	rovne(tune, ['1', '1', '1', '3', '3', '3', '0', '1'], 'melódia na gitare');
	rovne(await all(), tune.length, 'len melódia nemá nič navyše');
	for (const style of ['s basom', 'vybrnkávanie', 'bas a akord', 's akordmi']) {
		await p.getByRole('button', { name: style, exact: true }).click();
		await p.waitForFunction((n) => document.querySelectorAll('.taby .fret').length > n, tune.length);
		rovne((await melody()).length, tune.length, `${style}: počet nôt melódie`);
	}
	ok((await p.locator('.taby .word').allTextContents()).join(' ').startsWith('A- nič- ka'), 'slová pod tabmi');
	await p.screenshot({ path: path.join(out, 'taby-gitara.png') });
	await p.reload();
	await p.locator('.taby svg').first().waitFor();
	ok(await p.getByRole('button', { name: 's akordmi' }).getAttribute('aria-pressed') === 'true', 'štýl po obnovení ostal');

	await p.getByRole('button', { name: 'heligónka' }).click();
	await p.locator('.heli svg').first().waitFor();
	ok((await p.locator('.heli .no').count()) > tune.length, 'heligónka má dvojhlas');
	rovne((await p.locator('.heli .bass').allTextContents()).slice(0, 4), ['F', 'f', 'F', 'f'], 'basy heligónky');
	// F and C are both on the push, so this tune needs no turn of the bellows
	rovne([await p.locator('.heli path.tlak').count(), await p.locator('.heli path.tah').count()], [6, 0], 'mech ide celý čas na tlak');
	await p.getByRole('button', { name: 'len melódia' }).click();
	await p.waitForFunction((n) => document.querySelectorAll('.heli .no').length === n, tune.length);

	await p.getByRole('button', { name: 'ústna harmonika' }).click();
	await p.locator('.taby svg').first().waitFor();
	rovne(await melody(), ['4', '4', '4', '−4', '−4', '−4', '5', '4'], 'dierky harmoniky');

	const phone = await browser.newContext({ viewport: { width: 320, height: 568 } });
	const m = await phone.newPage();
	await m.goto(`${base}/notes/song/990020`);
	for (const part of ['gitara', 'ukulele', 'heligónka', 'ústna harmonika']) {
		await m.getByRole('button', { name: part, exact: true }).click();
		await m.locator('.taby svg, .heli svg').first().waitFor();
		ok(await m.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${part} na mobile preteká`);
	}
	await m.screenshot({ path: path.join(out, 'taby-mobil.png') });
	ok(!errors.length, `chyby na stránke: ${errors.join('; ')}`);
} finally {
	await browser.close();
}

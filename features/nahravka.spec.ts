// features/nahravka.md in a browser. The runner's stand-in for spevnik-audio hears the same short tune in every video
// but one, and answers „running“ until it was asked twice.
import path from 'node:path';
import { chromium } from 'playwright-core';
import { base, ok, out, rovne } from './check.ts';

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? '/usr/bin/chromium' });
try {
	const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
	await ctx.addCookies([{ name: 'ps_session', value: process.env.PS_COOKIE!, url: base }]);
	const p = await ctx.newPage();
	const errors: string[] = [];
	p.on('pageerror', (e) => errors.push(String(e)));

	await p.goto(`${base}/notes/song/990012/noty`);
	const link = p.getByLabel('Odkaz na YouTube');
	rovne(await link.inputValue(), 'https://www.youtube.com/watch?v=ccccccccccc', 'odkaz piesne je vyplnený');
	await p.screenshot({ path: path.join(out, 'nahravka-1.png') });
	await p.getByRole('button', { name: 'Vypočuť', exact: true }).click();
	await p.getByText('Oddeľujem spev').waitFor();
	await p.reload();
	await p.getByText('Návrh je v osnove').waitFor({ timeout: 20_000 });
	await p.locator('.staff svg').waitFor();
	ok((await p.locator('.staff').textContent())!.includes('nič'), 'slová pod notami');
	await p.screenshot({ path: path.join(out, 'nahravka-2.png'), fullPage: true });
	await p.getByRole('button', { name: '3/4' }).click();
	ok(await p.getByRole('button', { name: '3/4' }).getAttribute('aria-pressed') === 'true', 'takt sa prepol');
	await p.getByRole('button', { name: '4/4' }).click();
	await p.getByRole('button', { name: /^Uložiť/ }).click();
	await p.waitForURL((u) => u.pathname === '/notes/song/990012');
	await p.getByText('Z nahrávky, opravené').waitFor();

	// a video nobody sings in, and an address that is no video
	await p.goto(`${base}/notes/song/990002/noty`);
	await p.getByRole('button', { name: 'Vypočuť', exact: true }).click();
	await p.getByRole('alert').filter({ hasText: 'nepočul spev' }).waitFor({ timeout: 20_000 });
	await p.getByLabel('Odkaz na YouTube').fill('https://example.com/video');
	await p.getByRole('button', { name: 'Vypočuť', exact: true }).click();
	await p.getByRole('alert').filter({ hasText: 'Vlož odkaz na video' }).waitFor();
	ok(!errors.length, `chyby na stránke: ${errors.join('; ')}`);
} finally {
	await browser.close();
}

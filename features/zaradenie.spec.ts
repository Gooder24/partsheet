// features/zaradenie.md in a browser. Run through features/run.ts, which gives PS_BASE, PS_COOKIE and PS_OUT and seeds the
// songs 990101 to 990119, each already sorted by a person.
import path from 'node:path';
import { chromium } from 'playwright-core';
import { base, ok, out, rovne } from './check.ts';

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? '/usr/bin/chromium' });
try {
	const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, serviceWorkers: 'block' });
	await ctx.addCookies([{ name: 'ps_session', value: process.env.PS_COOKIE!, url: base }]);
	const p = await ctx.newPage();
	const errors: string[] = [];
	p.on('pageerror', (e) => errors.push(String(e)));
	const shot = (meno: string) => p.screenshot({ path: path.join(out, `zaradenie-${meno}.png`) });
	const zoznam = p.locator('ul.hits');
	const druh = p.getByRole('navigation', { name: 'Druh piesní' });

	// two lists, no liturgical song among the ordinary ones
	await p.goto(`${base}/chords?q=${encodeURIComponent('zo skúšky')}`);
	await zoznam.getByText('Baránok zo skúšky').waitFor();
	rovne(await zoznam.locator('h3').allTextContents(), ['Pane, zmiluj sa', 'Sláva Bohu', 'Aleluja', 'Svätý', 'Baránok Boží'], 'časti omše nejdú v jej poradí');
	await p.goto(`${base}/chords`);
	await zoznam.getByText('Idem do sveta').waitFor();
	ok(!(await zoznam.getByText('Svätý zo skúšky').count()), 'liturgická pieseň je medzi Piesňami');
	await druh.getByRole('link', { name: /Liturgické/ }).click();
	await zoznam.getByText('Svätý zo skúšky').waitFor();
	ok(!(await zoznam.getByText('Idem do sveta').count()), 'bežná pieseň je medzi Liturgickými');
	await shot('1-liturgicke');

	// the marks filter, and „chvály“ is not on every song with a place in worship
	await p.goto(`${base}/chords?tag=${encodeURIComponent('chvály')}`);
	await zoznam.getByText('Klaniam sa ti').waitFor();
	ok(!(await zoznam.getByText('Idem do sveta').count()), 'chvály má aj pieseň na poslanie');

	// the editor: an edit of the words alone leaves the sorting, a choice there changes the list
	const uloz = async () => { await p.getByRole('button', { name: /^Uložiť/ }).click(); await p.waitForURL((u) => !u.pathname.endsWith('/upravit')); };
	const uprav = async () => { await p.goto(`${base}/chords/song/990112/upravit`); await p.getByRole('group', { name: 'Druh' }).waitFor(); await p.waitForTimeout(800); };
	await uprav();
	await p.getByRole('group', { name: 'Druh' }).scrollIntoViewIfNeeded();
	await shot('2-editor');
	await p.getByRole('textbox', { name: 'Názov', exact: true }).fill('Idem do sveta znova');
	await uloz();
	await p.locator('dd').filter({ hasText: 'omša (záver), chvály (poslanie)' }).waitFor();
	await uprav();
	await p.getByRole('button', { name: 'Liturgická' }).click();
	ok(!(await p.getByRole('group', { name: 'Téma' }).count()), 'liturgická pieseň sa pýta na tému');
	await p.getByRole('button', { name: 'Otče náš' }).click();
	await shot('3-editor-liturgicka');
	await uloz();
	await p.locator('dd').filter({ hasText: 'liturgická, Otče náš' }).waitFor();
	await p.goto(`${base}/chords?druh=liturgicke`);
	await zoznam.locator('h3', { hasText: 'Otče náš' }).waitFor();
	await zoznam.getByText('Idem do sveta znova').waitFor();

	// a phone
	await p.setViewportSize({ width: 390, height: 844 });
	for (const [url, meno] of [['/chords', '4-mobil'], ['/chords/song/990111/upravit', '5-mobil-editor']] as const) {
		await p.goto(base + url);
		await p.waitForTimeout(500);
		ok(await p.evaluate(() => document.documentElement.scrollWidth <= 390), `${url} je na mobile širšia než obrazovka`);
		if (url.endsWith('upravit')) await p.getByRole('group', { name: 'Druh' }).scrollIntoViewIfNeeded();
		await shot(meno);
	}
	ok(!errors.length, `chyby na stránke: ${errors.join('; ')}`);
} finally {
	await browser.close();
}

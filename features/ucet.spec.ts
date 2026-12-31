// features/ucet.md in a browser. Run through features/run.ts, which gives PS_BASE, PS_COOKIE (tester) and PS_OUT.
import path from 'node:path';
import { chromium } from 'playwright-core';
import { base, ok, out } from './check.ts';

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? '/usr/bin/chromium' });
try {
	const ctx = await browser.newContext({ viewport: { width: 390, height: 780 } });
	const p = await ctx.newPage();
	const fotka = (meno: string) => p.screenshot({ path: path.join(out, `ucet-${meno}.png`) });
	const hydrated = () => p.waitForLoadState('networkidle');

	await p.goto(`${base}/chords`);
	await hydrated();
	await p.getByRole('link', { name: 'Pridať pieseň' }).scrollIntoViewIfNeeded();
	await fotka('1-akordy');
	await p.getByRole('link', { name: 'Pridať pieseň' }).click();
	await p.getByRole('heading', { name: 'Nový účet' }).waitFor();
	await hydrated();
	const zaloz = async (meno: string) => {
		await p.getByLabel('Meno').fill(meno);
		await p.getByLabel('Heslo', { exact: true }).fill('dlhé heslo');
		await p.getByRole('button', { name: 'Založiť účet' }).click();
	};
	await zaloz('TESTER');
	await p.getByRole('alert').filter({ hasText: 'už niekto má' }).waitFor();
	await hydrated();
	await p.getByLabel('Meno').fill('Janka Malá');
	await p.getByLabel('Heslo', { exact: true }).fill('dlhé heslo');
	await p.getByLabel('Ukázať heslo').check();
	ok(await p.getByLabel('Heslo', { exact: true }).getAttribute('type') === 'text', 'heslo sa neukázalo');
	await fotka('2-novy');
	await p.getByRole('button', { name: 'Založiť účet' }).click();

	await p.waitForURL('**/chords/import');
	await hydrated();
	// a phone hides the name in the header
	ok(await p.locator('.who .me').textContent() === 'Janka Malá', 'v hlavičke nie je meno nového účtu');
	await p.getByRole('tab', { name: 'Odkaz' }).click();
	await p.getByLabel('Odkazy, každý na nový riadok').fill(`${base}/library.json`);
	await p.getByRole('button', { name: 'Importovať' }).click();
	await p.getByText('Z nového účtu sa číta len z overených stránok').waitFor();
	await p.getByRole('tab', { name: 'Text' }).click();
	await p.getByLabel('Text piesní').fill('# Pieseň od Janky\nJanka Malá\nG        C\nNový spev vo vlastnom účte\nD        G\nznie dnes prvýkrát tu');
	await p.getByRole('button', { name: 'Importovať' }).click();
	const ulozena = p.getByRole('link', { name: 'Pieseň od Janky' });
	await ulozena.waitFor();
	await ulozena.scrollIntoViewIfNeeded();
	await fotka('3-ulozena');
	const pieseň = await ulozena.getAttribute('href');

	const stav = async (adresa: string) => (await ctx.request.get(base + adresa, { maxRedirects: 0 })).status();
	ok(await stav(`${pieseň}/upravit`) === 200, 'vlastnú pieseň neupraví');
	ok(await stav('/chords/song/990012/upravit') === 403, 'cudziu pieseň vie upraviť');
	ok(await stav('/biblia.json') === 401, 'nový účet číta to, čo je pre členov');
	// the address written another way is the same page
	for (const a of ['/premietanie', '/%70remietanie', '/manager/novy', '/lyrics/song/990012/slajdy']) ok(await stav(a) === 303, `${a} sa novému účtu otvorilo`);
	await p.goto(`${base}/premietanie`);
	await p.getByRole('heading', { name: 'Toto je pre členov spoločenstva' }).waitFor();
	await fotka('4-clenovia');

	// tester makes a community and the invitation opens the rest
	const t = await browser.newContext();
	await t.addCookies([{ name: 'ps_session', value: process.env.PS_COOKIE!, url: base }]);
	const tp = await t.newPage();
	const html = await t.request.post(`${base}/spolocenstva?/spolocenstvo`, { form: { meno: 'Zbor pre Janku' }, headers: { origin: base, accept: 'text/html' }, maxRedirects: 0 });
	await tp.goto(base + (html.headers()['location'] ?? '/spolocenstva'));
	const pozvanka = await tp.getByLabel('Odkaz, ktorým sa človek pridá sám').inputValue();
	await p.goto(base + new URL(pozvanka).pathname);
	await p.getByRole('button', { name: 'Pridať sa ako Janka Malá' }).click();
	await p.waitForURL('**/spolocenstva/*');
	ok(await stav('/premietanie') === 200, 'po pozvánke sa premietanie neotvorilo');

	await p.goto(`${base}/nastavenia`);
	await p.getByRole('button', { name: 'Odhlásiť' }).click();
	await p.goto(`${base}/prihlasenie`);
	await hydrated();
	await p.getByLabel('Meno').fill('janka malá');
	await p.getByLabel('Heslo').fill('dlhé heslo');
	await p.getByRole('button', { name: 'Prihlásiť' }).click();
	await p.locator('.who .me', { hasText: 'Janka Malá' }).waitFor({ state: 'attached' });
} finally {
	await browser.close();
}

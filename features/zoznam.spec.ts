// features/zoznam.md in a browser. Run through features/run.ts, which seeds the catalogue and gives PS_BASE, PS_COOKIE and PS_OUT.
import path from 'node:path';
import { chromium, type Page } from 'playwright-core';

const base = process.env.PS_BASE!;
const out = process.env.PS_OUT!;
const ok = (cond: unknown, what: string) => {
	if (!cond) throw new Error(what);
};
const nazvy = (p: Page) => p.locator('.piesne .nazov').allTextContents();
const sirka = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? '/usr/bin/chromium' });
try {
	const errors: string[] = [];
	const otvor = async (o: Parameters<typeof browser.newContext>[0], cookie?: string) => {
		const ctx = await browser.newContext(o);
		// the recordings themselves stay out of it
		await ctx.route((u) => /youtube|spotify|ytimg/.test(u.hostname), (r) => r.fulfill({ body: '' }));
		if (cookie) await ctx.addCookies([{ name: 'ps_session', value: cookie, url: base }]);
		const p = await ctx.newPage();
		p.setDefaultTimeout(8000);
		p.on('pageerror', (e) => errors.push(String(e)));
		return p;
	};

	// a visitor: every state, filters, search, playing; no names and no forms
	const guest = await otvor({ viewport: { width: 1366, height: 768 } });
	await guest.goto(`${base}/lyrics`);
	await guest.waitForLoadState('networkidle');
	await guest.keyboard.press('5');
	await guest.waitForURL('**/zoznam');
	ok((await nazvy(guest)).length === 50, `na strane je ${(await nazvy(guest)).length} piesní`);
	ok(await guest.getByRole('link', { name: 'Zahrať: Ruty šuty' }).getAttribute('href').then((h) => h?.startsWith('/lyrics/song/84')), 'Zahrať nevedie na pieseň');
	ok(!(await guest.locator('aside form').count()), 'hosť má v detaile formulár');
	ok(await guest.locator('aside').getByRole('link', { name: 'Prihlás sa' }).count(), 'hosť nemá odkaz na prihlásenie');
	await guest.getByRole('link', { name: /^Sporný typ/ }).click();
	await guest.waitForURL('**/zoznam?stav=edge');
	ok((await nazvy(guest)).join() === 'Rapová modlitba', `sporné sú ${await nazvy(guest)}`);
	await guest.getByText('Rap, akordy nemajú zmysel.').first().waitFor();
	await guest.goto(`${base}/zoznam?q=${encodeURIComponent('#4')}`);
	ok((await nazvy(guest)).join() === 'Pieseň z plánu', `#4 našlo ${await nazvy(guest)}`);
	await guest.goto(`${base}/zoznam?playlist=yt`);
	ok((await nazvy(guest)).join() === 'Len na YouTube', `len na YouTube sú ${await nazvy(guest)}`);
	await guest.goto(`${base}/zoznam`);
	await guest.getByRole('link', { name: 'Ďalšia strana' }).click();
	await guest.waitForURL('**/zoznam?strana=2');
	ok((await nazvy(guest)).length === 16, 'druhá strana nemá zvyšok');

	const p = await otvor({ viewport: { width: 1366, height: 768 } }, process.env.PS_COOKIE!);
	await p.goto(`${base}/zoznam`);
	await p.waitForLoadState('networkidle');
	const detail = p.locator('aside');
	const nadpis = (t: string) => detail.getByRole('heading', { name: t, exact: true }).waitFor();
	await p.screenshot({ path: path.join(out, 'zoznam.png') });
	// arrows walk the songs, / goes to the search
	for (const t of ['Čaká na kontrolu', 'Rapová modlitba', 'Pieseň z plánu']) { await p.keyboard.press('ArrowDown'); await nadpis(t); }
	await p.keyboard.press('/');
	ok(await p.evaluate(() => document.activeElement?.matches('input[name=q]')), '/ neskočilo do hľadania');
	await p.locator('h1').first().click();

	// take it, let it go
	const stav = (nazov: string) => p.locator('.riadok', { hasText: nazov }).locator('.vpravo');
	await detail.getByRole('button', { name: 'Vziať si' }).click();
	await stav('Pieseň z plánu').getByText('Rozpracované').waitFor();
	ok(await p.locator('.riadok', { hasText: 'Pieseň z plánu' }).locator('.nick').textContent() === 'Tester', 'pri piesni nie je meno');
	await detail.getByRole('button', { name: 'Uvoľniť' }).click();
	await stav('Pieseň z plánu').getByText('V pláne').waitFor();

	// listening: the verdict waits for 30 seconds
	await detail.getByRole('button', { name: /^Overiť počúvaním/ }).click();
	await detail.getByText(/verdikt môžeš dať o \d+ s/).waitFor();
	ok(await detail.getByRole('button', { name: 'Sedí' }).isDisabled(), 'verdikt sa dá dať hneď');
	await p.screenshot({ path: path.join(out, 'zoznam-pocuvanie.png') });

	// a missing link: refused, then saved with XP
	await p.keyboard.press('ArrowDown');
	await nadpis('Bez nahrávky');
	const odkaz = detail.getByRole('textbox', { name: 'Odkaz na YouTube alebo Spotify' });
	await odkaz.fill('https://example.com/x');
	await odkaz.press('Enter');
	await detail.getByText('Vlož odkaz na video z YouTube').waitFor();
	await odkaz.fill('https://youtu.be/zoznam00005');
	await odkaz.press('Enter');
	await p.getByText('+10 XP').first().waitFor();
	await p.screenshot({ path: path.join(out, 'zoznam-xp.png') });

	// adding: the new song has its name and the video
	await p.getByRole('link', { name: '+ Do spevníka: Bez nahrávky' }).click();
		await p.waitForURL((u) => u.pathname === '/chords/nova');
	ok(new URL(p.url()).searchParams.get('zoznam') === 'sp:zoznam5:5', `pridanie nevie, z ktorej piesne prišlo: ${p.url()}`);
	ok(await p.locator('input[name=title]').inputValue() === 'Bez nahrávky', 'nová pieseň nemá názov');
	ok((await p.locator('input[name=youtube]').inputValue()).includes('watch?v=zoznam00005'), 'nová pieseň nemá video');

	// the next one to check, done: +25 and it is Hotové in the list
	const k = await otvor({ viewport: { width: 1366, height: 768 } }, process.env.PS_COOKIE_DRUHY!);
	await k.goto(`${base}/zoznam`);
	await k.getByRole('button', { name: /Ďalšia pieseň na overenie/ }).click();
	await k.waitForURL('**/chords/song/990030/kontrola');
	await k.getByRole('button', { name: /Overené/ }).click();
	await k.getByText('+25 XP').first().waitFor();
	await k.goto(`${base}/zoznam`);
	await k.locator('.riadok', { hasText: 'Čaká na kontrolu' }).locator('.vpravo').getByText('Hotové').waitFor();
	const pas = k.getByRole('region', { name: 'Ako sme na tom' });
	ok(await pas.getByText('Level 1').count(), 'po 25 XP nie je level 1');
	ok((await pas.locator('ol li').allTextContents()).join().includes('Druhý človek'), 'overenie nie je v rebríčku týždňa');

	// a phone: the song replaces the list and back
	const m = await otvor({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }, process.env.PS_COOKIE_DRUHY!);
	await m.goto(`${base}/zoznam`);
	await m.waitForLoadState('networkidle');
	ok((await sirka(m)) <= 0, `na mobile stránka presahuje o ${await sirka(m)} px`);
	await m.screenshot({ path: path.join(out, 'zoznam-mobil.png') });
	const treti = m.getByRole('link', { name: 'Ďalšia pieseň 12', exact: true });
	await treti.scrollIntoViewIfNeeded();
	const odkial = await m.evaluate(() => scrollY);
	await treti.click();
	await m.locator('aside').getByRole('heading', { name: 'Ďalšia pieseň 12' }).waitFor();
	ok(!(await m.locator('.piesne').isVisible()), 'na mobile vidno zoznam aj pieseň');
	await m.screenshot({ path: path.join(out, 'zoznam-mobil-piesen.png') });
	await m.getByRole('link', { name: 'Späť na zoznam' }).click();
	await m.locator('.piesne').waitFor();
	await m.waitForTimeout(300);
	ok(Math.abs((await m.evaluate(() => scrollY)) - odkial) < 60, 'návrat nevrátil zoznam tam, kde bol');
	ok(!errors.length, `chyby na stránke: ${errors.join('; ')}`);
} finally {
	await browser.close();
}

// features/priprava.md in a browser: a Mass prepared from its church down to what stands at the bottom right of the
// screen. Run through features/run.ts, which seeds the songs of program.spec.ts, two made-up translations of the Bible,
// and readings, those of Christmas Day for two Masses.
import path from 'node:path';
import { chromium, type Page } from 'playwright-core';
import { base, ok, out, rovne } from './check.ts';

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? '/usr/bin/chromium', args: ['--password-store=basic'] });
try {
	const errors: string[] = [];
	const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, serviceWorkers: 'block' });
	await ctx.addCookies([{ name: 'ps_session', value: process.env.PS_COOKIE!, url: base }]);
	ctx.setDefaultTimeout(8000);
	const p = await ctx.newPage();
	p.on('pageerror', (e) => errors.push(String(e)));
	// the page from the server and the one in the browser are the same
	p.on('console', (m) => { if (m.type() === 'error' || /hydrat/.test(m.text())) errors.push(m.text()); });
	const shot = (name: string, page: Page = p) => page.screenshot({ path: path.join(out, `priprava-${name}.png`), animations: 'disabled' });
	const rd = (kde: string) => p.locator('.prg .rd').filter({ has: p.locator('.kde').getByText(kde, { exact: true }) });
	const miesta = () => p.locator('.prg .rd .kde').allTextContents();
	const piesen = (kde: string) => rd(kde).locator('.tit b').textContent();
	const preco = async () => (await p.locator('.prg .rd .preco').allTextContents()).join(' | ');
	const citania = () => p.locator('.citania li .lnk:not(a)').allTextContents();
	const nadpis = p.locator('.denh .when');
	const den = async (co: string, h1: string) => {
		await p.getByLabel('Deň alebo sviatok').fill(co);
		await p.keyboard.press('Enter');
		await p.getByRole('heading', { level: 1, name: h1 }).waitFor();
	};

	// ---- the church first, then the day and the hour: on the eve of a holy day the texts are of the next one ----
	await p.goto(`${base}/manager/novy-program`);
	await p.waitForFunction(() => document.activeElement?.id === 'den');
	await p.getByRole('combobox', { name: 'Miesto' }).selectOption({ label: 'Nové miesto…' });
	await p.getByLabel('Meno nového miesta').fill('Kostol na prípravu');
	await p.getByLabel('Deň alebo sviatok').fill('5. 1.');
	await p.keyboard.press('Enter');
	await p.getByLabel('Začiatok').fill('18:00');
	await p.locator('.predvecer').getByText('texty má už z ďalšieho dňa').waitFor();
	await p.getByRole('heading', { level: 1, name: 'Zjavenie Pána' }).waitFor();
	ok((await p.locator('.predvecer').textContent())?.includes('5. 1.') && (await p.locator('.predvecer').textContent())?.includes('o 18:00'), `predvečer: ${await p.locator('.predvecer').textContent()}`);
	await shot('01-predvecer');
	await p.locator('.predvecer').getByRole('button', { name: /^Radšej/ }).click();
	ok(!(await p.getByRole('heading', { level: 1, name: 'Zjavenie Pána' }).count()), 'nedá sa ostať pri textoch toho dňa');

	// ---- the readings: which Mass, another day, one by one ----
	await den('25. 12.', 'Narodenie Pána');
	ok((await nadpis.textContent())?.includes('o 18:00'), `pri dni nie je hodina: ${await nadpis.textContent()}`);
	await rd('Prvé čítanie').getByText('Iz 9, 1-6').waitFor();
	rovne(await citania(), ['Iz 9, 1-6', 'Ž 96, 1-3', 'Lk 2, 1-14'], 'čítania prvej omše dňa');
	await p.getByLabel('Čítania', { exact: true }).selectOption({ label: 'Omša cez deň' });
	rovne(await citania(), ['Iz 52, 7-10', 'Ž 98, 1-6', 'Lk 2, 15-20'], 'čítania omše cez deň');
	ok((await rd('Evanjelium').textContent())?.includes('Lk 2, 15-20'), 'v programe nie je evanjelium vybranej omše');
	await shot('02-citania');
	await p.getByLabel('Čítania', { exact: true }).selectOption({ label: 'Z iného dňa…' });
	await p.getByLabel('Z ktorého dňa').fill('6. 1.');
	await p.locator('#dnic').getByText('Zjavenie Pána').waitFor();
	await shot('03-iny-den');
	await p.keyboard.press('Enter');
	await rd('Prvé čítanie').getByText('Iz 60, 1-6').waitFor();
	await p.getByRole('heading', { level: 1, name: 'Narodenie Pána' }).waitFor();
	rovne(await citania(), ['Iz 60, 1-6', 'Ž 23, 1-3. 4', '1 Kor 12, 3-7', 'Jn 3, 14-17'], 'čítania iného dňa');
	await p.getByLabel('Čítania', { exact: true }).selectOption({ label: 'Omša cez deň' });
	await rd('Prvé čítanie').getByText('Iz 52, 7-10').waitFor();
	// the psalm alone, from the other translation; and what the screen says about it
	await p.locator('.citania').getByRole('button', { name: 'Ž 98, 1-6' }).click();
	await p.getByLabel('Hľadať v Biblii').fill('žalm 23, 1');
	await p.getByLabel('Preklad Biblie').selectOption({ label: 'Druhý preklad' });
	await p.locator('.vyberac [role=option]').filter({ hasText: 'inak: ' }).first().waitFor();
	await shot('04-preklad');
	await p.getByLabel('Hľadať v Biblii').focus();
	await p.keyboard.press('Enter');
	await rd('Žalm').getByText('Ž 23, 1', { exact: true }).waitFor();
	rovne(await citania(), ['Iz 52, 7-10', 'Ž 23, 1', 'Lk 2, 15-20'], 'vymenil sa iný riadok ako žalm');
	await p.locator('.citania').getByRole('button', { name: 'Lk 2, 15-20' }).click();
	await p.getByLabel('Vpravo dole na plátne').fill('Lukáš, 2. kapitola');
	await rd('Evanjelium').scrollIntoViewIfNeeded();
	await shot('05-zdroj');
	await p.keyboard.press('Enter');

	// ---- how the songs are picked ----
	await p.getByLabel('Vybrať piesne').selectOption({ label: 'podľa čítaní' });
	ok((await preco()).includes('(evanjelium)'), `pri piesňach nie je, z ktorého čítania sú: ${await preco()}`);
	await shot('06-podla-citani');
	await p.getByLabel('Vybrať piesne').selectOption({ label: 'podľa hudobníka' });
	ok((await preco()).includes('hrávaš ju'), `podľa hudobníka: ${await preco()}`);
	await p.getByLabel('Vybrať piesne').selectOption({ label: 'podľa nálady' });
	await p.getByLabel('Nálada').selectOption({ label: 'pokojná' });
	ok((await preco()).includes('nálada pokojná'), `podľa nálady: ${await preco()}`);
	// a song picked by hand stays through another proposal
	await rd('Obetovanie').click({ position: { x: 20, y: 12 } });
	await p.keyboard.press('Enter');
	await p.getByLabel('Hľadať pieseň').fill('250');
	await p.keyboard.press('Enter');
	await rd('Obetovanie').getByText('JKS 250').waitFor();
	const pred = (await p.locator('.prg .rd .tit b').allTextContents()).join('|');
	for (let i = 0; i < 8 && (await p.locator('.prg .rd .tit b').allTextContents()).join('|') === pred; i++) await p.getByRole('button', { name: 'Iný návrh piesní' }).click();
	ok((await p.locator('.prg .rd .tit b').allTextContents()).join('|') !== pred, 'iný návrh piesní nič nezmenil');
	ok((await rd('Obetovanie').textContent())?.includes('JKS 250'), 'iný návrh zmenil pieseň vybranú ručne');

	// ---- the kind of liturgical songs: one author, sung where it would be prayed ----
	const autor = p.getByLabel('Liturgické piesne').locator('option').filter({ hasText: 'Ján Skúšobný' });
	ok(/Svätý, Otče náš|Otče náš, Svätý/.test((await autor.textContent())!), `pri autorovi nie je, čo má: ${await autor.textContent()}`);
	await p.getByLabel('Liturgické piesne').selectOption((await autor.getAttribute('value'))!);
	rovne([await piesen('Svätý'), await piesen('Otče náš')], ['Svätý od Jána', 'Otče náš od Jána'], 'liturgické piesne od autora');
	await rd('Svätý').scrollIntoViewIfNeeded();
	await shot('07-liturgicke');

	// ---- the order ----
	const zvycajne = await miesta(), i = zvycajne.indexOf('Prosby');
	await rd('Prosby').click({ position: { x: 20, y: 12 } });
	await p.keyboard.press('Alt+ArrowUp');
	const nove = zvycajne.toSpliced(i, 1).toSpliced(i - 1, 0, 'Prosby');
	rovne(await miesta(), nove, 'Alt a šípka neposunuli riadok');
	await rd('Prosby').getByRole('button', { name: 'Posunúť nižšie' }).click();
	rovne(await miesta(), zvycajne, 'posun späť');
	await rd('Prosby').getByRole('button', { name: 'Posunúť vyššie' }).click();
	await shot('08-poradie');
	ok((await piesen('Otče náš')) === 'Otče náš od Jána', 'zmena poradia zmenila aj pieseň');

	// ---- saved, on Prehľad, and opened again the same ----
	const tituly = () => p.locator('.prg .rd .tit b').allTextContents(), pripravene = await tituly();
	await p.keyboard.press('Control+s');
	await p.waitForURL(/\/manager\/\d+$/);
	const id = new URL(p.url()).pathname.split('/').pop()!;
	rovne([await miesta(), await tituly()], [nove, pripravene], 'uložená omša nie je tá pripravená');
	ok((await p.locator('main').textContent())?.includes('o 18:00'), 'uložená omša nemá hodinu');
	await shot('09-ulozena');
	await p.goto(`${base}/manager`);
	ok((await p.locator('table.programy').textContent())?.includes('18:00'), 'na Prehľade nie je hodina');
	await p.goto(`${base}/manager/${id}/program`);
	await p.waitForTimeout(800);
	ok(!errors.length, `chyby pri otvorení: ${errors.join('; ')}`);
	rovne([await miesta(), await tituly()], [nove, pripravene], 'omša otvorená na úpravu nie je tá uložená');
	const vybrane = (l: string) => p.getByLabel(l, { exact: true }).evaluate((s) => (s as HTMLSelectElement).selectedOptions[0].text);
	rovne([await vybrane('Čítania'), await vybrane('Vybrať piesne'), await vybrane('Nálada'), await p.getByLabel('Začiatok').inputValue()], ['Omša cez deň', 'podľa nálady', 'pokojná', '18:00'], 'voľby po otvorení');
	await p.waitForTimeout(500);
	let pytaSa = false;
	p.once('dialog', (d) => { pytaSa = true; void d.accept(); });
	await p.getByRole('link', { name: 'Zrušiť' }).click();
	await p.waitForURL(new RegExp(`/manager/${id}$`));
	ok(!pytaSa, 'odchod z nezmenenej omše sa pýta');

	// ---- a new Mass from the page of the church has it picked ----
	await p.getByRole('link', { name: 'Kostol na prípravu', exact: true }).click();
	await p.waitForURL(/\/miesta\/\d+$/);
	const kostol = new URL(p.url()).pathname;
	await shot('10-kostol');
	await p.getByRole('link', { name: 'Nová omša alebo chvály' }).click();
	await p.locator('.prg .rd').first().waitFor();
	ok((await p.getByRole('combobox', { name: 'Miesto' }).evaluate((s) => (s as HTMLSelectElement).selectedOptions[0].text)) === 'Kostol na prípravu', 'nová omša z kostola ho nemá vybraný');

	// ---- the bottom right of the screen ----
	const plocha = await browser.newContext({ viewport: { width: 1280, height: 720 }, serviceWorkers: 'block' });
	const platno = await plocha.newPage();
	platno.on('pageerror', (e) => errors.push(`plátno: ${e}`));
	await plocha.addCookies([{ name: 'ps_session', value: process.env.PS_COOKIE!, url: base }]);
	await platno.goto(base + kostol);
	await platno.getByRole('button', { name: 'Premietať z tohto zariadenia' }).click();
	await platno.waitForURL(/\/platno\/[A-Z2-9]{6}$/);
	await platno.locator('.platno:not(.volne)').waitFor();
	await p.goto(`${base}/manager/${id}`);
	await p.getByRole('link', { name: 'Premietať: Kostol na prípravu' }).click();
	await p.waitForURL(/\/premietanie\/[A-Z2-9]{6}/);
	await p.locator('.mk.zive').waitFor();
	if (!(await p.locator('.piesne li').count())) await p.getByLabel('Program zo spevníka').selectOption(id);
	const naPlatno = async (riadok: string, slajd: string, zdroj: string, obrazok: string) => {
		await p.locator('.piesne li').filter({ hasText: riadok }).first().getByRole('button').first().click();
		await p.locator('.slajdy .slajd').filter({ hasText: slajd }).first().click();
		await platno.locator('.platno .slova').filter({ hasText: slajd }).waitFor();
		await platno.waitForFunction((z) => [...document.querySelectorAll('.zdroj')].map((x) => x.textContent).join() === z, zdroj).catch(async () => { throw new Error(`vpravo dole je „${await platno.locator('.zdroj').allTextContents()}“, má byť „${zdroj}“`); });
		await platno.waitForTimeout(500);
		await shot(obrazok, platno);
	};
	await naPlatno('Ž 23, 1', 'inak: Prvý riadok', 'Ž 23, 1, Druhý preklad', '11-platno-zalm');
	await naPlatno('Lk 2, 15-20', 'choď do sveta', 'Lukáš, 2. kapitola', '12-platno-evanjelium');
	const okraj = (await platno.locator('.zdroj').boundingBox())!;
	ok(okraj.x > 640 && okraj.y > 600 && okraj.x + okraj.width <= 1280 && okraj.y + okraj.height <= 720, `zdroj nie je vpravo dole: ${JSON.stringify(okraj)}`);
	await naPlatno('JKS 250', 'JKS 250', '', '13-platno-piesen');

	// ---- a phone, also a narrow one ----
	for (const width of [390, 320]) {
		const mobil = await browser.newContext({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
		await mobil.addCookies([{ name: 'ps_session', value: process.env.PS_COOKIE!, url: base }]);
		const m = await mobil.newPage();
		m.on('pageerror', (e) => errors.push(`mobil: ${e}`));
		await m.goto(`${base}/manager/${id}/program`);
		await m.waitForTimeout(500);
		await shot(`14-mobil-${width}`, m);
		await m.locator('.citania').scrollIntoViewIfNeeded();
		await shot(`15-mobil-${width}-citania`, m);
		await m.locator('.citania').getByRole('button', { name: 'Ž 23, 1' }).click();
		await m.getByLabel('Vpravo dole na plátne').waitFor();
		await shot(`16-mobil-${width}-vyber`, m);
		const sirka = await m.evaluate(() => document.documentElement.scrollWidth);
		ok(sirka <= width, `príprava je na mobile ${width} široká ${sirka}`);
		await mobil.close();
	}
	await plocha.close();
	ok(!errors.length, `chyby na stránke: ${errors.join('; ')}`);
} finally {
	await browser.close();
}

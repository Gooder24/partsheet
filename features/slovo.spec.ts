// features/slovo.md in a browser. Run through features/run.ts, which seeds a made-up Bible, the same made-up readings for
// every day, and the songs of program.spec.ts.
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
	const shot = (name: string, page: Page = p, fullPage = false) => page.screenshot({ path: path.join(out, `slovo-${name}.png`), animations: 'disabled', fullPage });
	const rd = (kde: string) => p.locator('.prg .rd').filter({ has: p.locator('.kde').getByText(kde, { exact: true }) });
	/** the buttons of a row are there once it is the current one */
	const tlacidlo = async (kde: string, meno: string) => { await rd(kde).click({ position: { x: 20, y: 12 } }); await rd(kde).getByRole('button', { name: meno }).click(); };
	const miesta = () => p.locator('.prg .rd .kde').allTextContents();
	const novy = async () => {
		await p.goto(`${base}/manager/novy-program`);
		await p.waitForFunction(() => document.activeElement?.id === 'den');
	};
	const uloz = async () => {
		await p.keyboard.press('Control+s');
		await p.waitForURL(/\/manager\/\d+$/);
		return Number(new URL(p.url()).pathname.split('/').pop());
	};

	// ---- a whole Mass: what is read, prayed and answered, in its order ----
	await novy();
	await p.getByLabel('Deň alebo sviatok').fill('turice');
	await p.locator('#dni').getByText('Zoslanie Ducha Svätého', { exact: true }).waitFor();
	await p.keyboard.press('Enter');
	await rd('Prvé čítanie').getByText('Iz 60, 1-6').waitFor();
	rovne(await miesta(), ['Vstup', 'Úvod', 'Pane, zmiluj sa', 'Glória', 'Prvé čítanie', 'Žalm', 'Druhé čítanie', 'Sekvencia', 'Aleluja', 'Evanjelium', 'Krédo', 'Prosby', 'Obetovanie', 'Nad darmi', 'Prefácia', 'Svätý', 'Tajomstvo viery', 'Otče náš', 'Baránok', 'Pred prijímaním', 'Prijímanie', 'Prijímanie, druhá', 'Poďakovanie', 'Požehnanie', 'Záver'], 'miesta celej omše');
	ok((await rd('Žalm').textContent())?.includes('Pane, veď nás svojou cestou.'), 'pri žalme nie je refrén');
	ok((await rd('Druhé čítanie').textContent())?.includes('1 Kor 12, 3-7'), 'druhé čítanie nie je čítanie dňa');
	await rd('Evanjelium').getByText('Ukázať text').click();
	await rd('Evanjelium').getByText('V tom čase prišiel človek po ceste.').waitFor();
	ok((await rd('Evanjelium').locator('.modl b').allTextContents()).join('|') === 'I s duchom tvojím.|Sláva tebe, Pane.|Chvála tebe, Kriste.', 'pri evanjeliu nie sú odpovede ľudu');
	await rd('Evanjelium').scrollIntoViewIfNeeded();
	await shot('01-omsa');

	// a shorter form of the Gospel, from the readings of that day
	await tlacidlo('Evanjelium', 'Vybrať');
	const vyber = p.locator('.vyberac [role=option]');
	await vyber.filter({ hasText: 'iná možnosť' }).click();
	await rd('Evanjelium').getByText('Jn 3, 14-15').waitFor();

	// the petitions are a draft to write into; R.: is what the people say
	await tlacidlo('Prosby', 'Upraviť');
	const text = p.getByLabel('Text', { exact: true });
	ok((await text.inputValue()).includes('R.: Prosíme ťa, vyslyš nás.'), 'prosby nemajú návrh s odpoveďou ľudu');
	await text.fill('K.: Bratia a sestry, prosme spolu.\n\nK.: Za náš zbor.\nR.: Prosíme ťa, vyslyš nás.\n\nK.: Vypočuj nás.\nR.: Amen.');
	await rd('Prosby').scrollIntoViewIfNeeded();
	await shot('02-prosby');
	await rd('Prosby').getByRole('button', { name: 'Hotovo' }).last().click();

	// ---- the Bible: by its place and by its words ----
	await rd('Poďakovanie').click({ position: { x: 20, y: 12 } });
	await p.getByRole('button', { name: 'Pridať z Biblie' }).click();
	const pole = p.getByLabel('Hľadať v Biblii');
	await pole.fill('svetlo');
	await vyber.filter({ hasText: 'Gn 1, 1' }).waitFor();
	await pole.fill('ján 3 16');
	await vyber.filter({ hasText: 'Jn 3, 14-20' }).waitFor();
	rovne((await vyber.locator('b').allTextContents()), ['Jn 3, 16', 'Jn 3, 14-20', 'Jn 3'], 'Biblia pri mieste neponúka verš, odsek a kapitolu');
	await shot('03-biblia');
	await p.keyboard.press('Enter');
	await p.locator('.prg .rd').filter({ hasText: 'Jn 3, 16' }).filter({ hasText: 'Evanjelium podľa Jána' }).waitFor();
	const pripravene = await miesta(), omsa = await uloz();
	rovne(await miesta(), pripravene, 'uložená omša nie je tá pripravená');
	await rd('Prosby').getByText('Ukázať text').click();
	await rd('Prosby').getByText('Za náš zbor.').waitFor();
	await shot('04-ulozena');

	// opened again nothing is a change; the print has the words, or the songs alone
	await p.goto(`${base}/manager/${omsa}/program`);
	await rd('Evanjelium').getByText('Jn 3, 14-15').waitFor();
	rovne(await miesta(), pripravene, 'omša otvorená na úpravu nie je tá uložená');
	await p.waitForTimeout(500);
	let pytaSa = false;
	p.once('dialog', (d) => { pytaSa = true; void d.accept(); });
	await p.getByRole('link', { name: 'Zrušiť' }).click();
	await p.waitForURL(new RegExp(`/manager/${omsa}$`));
	ok(!pytaSa, 'odchod z nezmenenej omše sa pýta');
	await p.goto(`${base}/manager/${omsa}/tlac?mod=text`);
	const papier = async () => (await p.locator('.paper').textContent())!.replace(/\s+/g, ' ');
	for (const t of ['V tom čase prišiel človek.', 'Za náš zbor.', 'Krátke druhé čítanie zo skúšky.', 'Skúšobný verš o svetle']) ok((await papier()).includes(t), `na tlači nie je „${t}“`);
	await p.getByRole('link', { name: 'Len piesne' }).click();
	await p.waitForURL(/co=piesne/);
	await p.waitForFunction(() => !document.querySelector('.paper')?.textContent?.includes('Za náš zbor.'));
	ok((await papier()).includes('Príď k nám, Duchu'), 'na tlači piesní nie sú piesne');

	// ---- on the screen: what the people say stands out ----
	const plocha = await browser.newContext({ viewport: { width: 1280, height: 720 }, serviceWorkers: 'block' });
	const platno = await plocha.newPage();
	platno.on('pageerror', (e) => errors.push(`plátno: ${e}`));
	await platno.goto(`${base}/platno`);
	await platno.waitForURL(/\/platno\/[A-Z2-9]{6}$/);
	await platno.locator('.parovanie .kod').waitFor();
	const kod = new URL(platno.url()).pathname.split('/').pop()!;
	await p.goto(`${base}/manager/${omsa}`);
	await p.getByRole('link', { name: 'Premietať' }).click();
	await p.getByLabel('Kód z obrazovky').fill(kod);
	await p.getByRole('button', { name: 'Pridať plátno' }).click();
	await p.waitForURL(/\/premietanie\/[A-Z2-9]{6}/);
	await p.locator('.mk.zive').waitFor();
	if (!(await p.locator('.piesne li').count())) await p.getByLabel('Program zo spevníka').selectOption(String(omsa));
	const rad = p.locator('.piesne li'), dlazdice = p.locator('.slajdy .slajd');
	const slova = platno.locator('.platno .slova').last();
	/** the slide with these words goes on the screen; what the people say there is set apart */
	const naPlatno = async (piesen: string, slajd: string, lud: string[], obrazok = '') => {
		await rad.filter({ hasText: piesen }).first().getByRole('button').first().click();
		await dlazdice.filter({ hasText: slajd }).first().click();
		await slova.filter({ hasText: slajd }).waitFor({ timeout: 5000 }).catch(() => { throw new Error(`na plátne nie je „${slajd}“`); });
		rovne(await slova.locator('p.lud').allTextContents(), lud, `čo na plátne hovorí ľud pri „${slajd}“`);
		await platno.waitForFunction(() => { const l = [...document.querySelectorAll('.platno .slova')]; return l.length === 1 && getComputedStyle(l[0]).opacity === '1'; });
		if (obrazok) await shot(obrazok, platno);
	};
	await naPlatno('Začiatok omše', 'I s duchom tvojím.', ['Amen.', 'I s duchom tvojím.']).catch(async () => naPlatno('Začiatok omše', 'I s duchom tvojím.', ['I s duchom tvojím.']));
	await naPlatno('Iz 60, 1-6', 'druhá veta', [], '05-platno-citanie');
	await naPlatno('Iz 60, 1-6', 'Bohu vďaka.', ['Bohu vďaka.']);
	await naPlatno('Ž 23, 1-3. 4', 'druhej strofy', ['Pane, veď nás svojou cestou.'], '06-platno-zalm');
	await naPlatno('Jn 3, 14-15', 'Sláva tebe, Pane.', ['I s duchom tvojím.', 'Sláva tebe, Pane.'], '07-platno-evanjelium');
	await naPlatno('Prosby', 'Za náš zbor.', ['Prosíme ťa, vyslyš nás.'], '08-platno-prosby');
	await shot('09-ovladac');

	// ---- something nobody planned, added right on the controller ----
	const pridaj = p.getByLabel('Hľadať, čo pridať');
	await p.getByRole('group', { name: 'Pridať do programu' }).getByRole('button', { name: 'Biblia' }).click();
	await pridaj.fill('žalm 23');
	await shot('10-ovladac-biblia');
	await p.locator('.najdene').getByRole('button', { name: /Ž 23/ }).first().click();
	await naPlatno('Žalm', 'Prvý riadok 2. verša', []);
	await p.getByRole('group', { name: 'Pridať do programu' }).getByRole('button', { name: 'Ruženec' }).click();
	await pridaj.fill('kane');
	await p.locator('.najdene').getByRole('button', { name: /Káne/ }).first().click();
	await rad.filter({ hasText: 'Káne' }).first().getByRole('button').first().click();
	const siedmy = dlazdice.filter({ hasText: '7' }).filter({ hasText: 'Káne' }).first();
	await siedmy.click();
	await platno.locator('.zrnka i.bolo').nth(6).waitFor();
	ok((await platno.locator('.zrnka i').count()) === 10 && (await platno.locator('.zrnka i.bolo').count()) === 7, 'desiatok neukazuje siedme z desiatich zrniek');
	await platno.waitForTimeout(700);
	await shot('11-platno-desiatok', platno);
	await shot('12-ovladac-ruzenec');

	// ---- adoration with a psalm, a Gospel, a reflection and a decade ----
	await novy();
	await p.getByRole('radio', { name: 'Adorácia' }).click();
	await rd('Zamyslenie').waitFor();
	for (const m of ['Žalm', 'Božie slovo', 'Zamyslenie', 'Desiatok ruženca']) ok((await miesta()).includes(m), `v adorácii nie je ${m}`);
	ok((await rd('Božie slovo').textContent())?.includes('Jn 3, 14-17'), 'v adorácii nie je evanjelium dňa');
	await tlacidlo('Desiatok ruženca', 'Vybrať');
	await p.getByLabel('Hľadať tajomstvo').fill('tŕním');
	await p.keyboard.press('Enter');
	await rd('Desiatok ruženca').locator('.tit').getByText('tŕním korunovaný').waitFor();
	await tlacidlo('Zamyslenie', 'Upraviť');
	await p.getByLabel('Text', { exact: true }).fill('Zostaňme chvíľu v tichu.\n\nČo mi dnes hovorí Boh?');
	await rd('Zamyslenie').scrollIntoViewIfNeeded();
	await shot('13-adoracia');
	const ador = await uloz();
	ok((await rd('Desiatok ruženca').textContent())?.includes('tŕním korunovaný'), 'uložená adorácia nemá vybraný desiatok');
	await shot('14-adoracia-ulozena', p, true);

	// ---- nobody but a signed-in person gets the texts from the app ----
	for (const u of ['/biblia.json?q=svetlo', '/citania.json?den=2027-01-17']) ok((await fetch(base + u, { redirect: 'manual' })).status !== 200, `${u} dostane aj neprihlásený`);

	// ---- a phone, also a narrow one ----
	for (const width of [390, 320]) {
		const mobil = await browser.newContext({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
		await mobil.addCookies([{ name: 'ps_session', value: process.env.PS_COOKIE!, url: base }]);
		const m = await mobil.newPage();
		m.on('pageerror', (e) => errors.push(`mobil: ${e}`));
		for (const [url, meno] of [['/manager/novy-program', 'novy'], [`/manager/${ador}`, 'program'], [`/premietanie/${kod}`, 'ovladac']] as const) {
			await m.goto(base + url);
			await m.waitForTimeout(500);
			if (meno === 'novy') { await m.locator('.rd').filter({ hasText: 'Prosby' }).click({ position: { x: 20, y: 12 } }); await m.locator('.rd').filter({ hasText: 'Prosby' }).getByRole('button', { name: 'Upraviť' }).click(); await m.getByLabel('Text', { exact: true }).waitFor(); }
			const sirka = await m.evaluate(() => document.documentElement.scrollWidth);
			await shot(`15-mobil-${width}-${meno}`, m);
			ok(sirka <= width, `${url} je na mobile ${width} široká ${sirka}`);
		}
		await mobil.close();
	}
	await plocha.close();
	ok(!errors.length, `chyby na stránke: ${errors.join('; ')}`);
} finally {
	await browser.close();
}

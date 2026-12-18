// features/program.md in a browser. Run through features/run.ts, which gives PS_BASE, PS_COOKIE and PS_OUT and seeds
// tester's songs 990101 to 990119, sorted to the places of a Mass and of an evening of worship. The days are found by
// their names, so the check holds in any week of the year.
import path from 'node:path';
import { chromium, type Dialog, type Page } from 'playwright-core';

const base = process.env.PS_BASE!;
const out = process.env.PS_OUT!;
const ok = (cond: unknown, what: string) => {
	if (!cond) throw new Error(what);
};
const rovne = (a: unknown, b: unknown, what: string) => ok(JSON.stringify(a) === JSON.stringify(b), `${what}:\n  je   ${JSON.stringify(a)}\n  malo ${JSON.stringify(b)}`);

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? '/usr/bin/chromium', args: ['--password-store=basic'] });
try {
	const errors: string[] = [];
	const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, serviceWorkers: 'block' });
	await ctx.addCookies([{ name: 'ps_session', value: process.env.PS_COOKIE!, url: base }]);
	const p = await ctx.newPage();
	p.on('pageerror', (e) => errors.push(String(e)));
	const shot = (name: string, page: Page = p) => page.screenshot({ path: path.join(out, `program-${name}.png`), animations: 'disabled' });
	const rd = (kde: string) => p.locator('.prg .rd').filter({ has: p.locator('.kde').getByText(kde, { exact: true }) });
	/** the programme as the page shows it: place, title, key */
	const riadky = (page: Page = p) => page.locator('.prg .rd').evaluateAll((l) => l.map((r) => ['.kde', '.tit b', '.ton .key-i'].map((s) => r.querySelector(s)?.textContent?.trim() ?? '')));
	const piesen = (kde: string) => rd(kde).locator('.tit b').textContent();
	/** a new programme, once the page answers to keys: on a computer the day is ready to be typed */
	const novy = async () => {
		await p.goto(`${base}/manager`);
		await p.getByRole('link', { name: 'Nová omša alebo chvály' }).click();
		await p.locator('.prg .rd').first().waitFor();
		await p.waitForFunction(() => document.activeElement?.id === 'den');
	};
	const den = async (co: string, h1: string) => {
		await p.getByLabel('Deň alebo sviatok').fill(co);
		await p.locator('#dni').getByText(h1, { exact: true }).waitFor();
		await p.keyboard.press('Enter');
		await p.getByRole('heading', { level: 1, name: h1 }).waitFor();
	};
	const uloz = async () => {
		await p.keyboard.press('Control+s');
		await p.waitForURL(/\/manager\/\d+$/);
		return Number(new URL(p.url()).pathname.split('/').pop());
	};

	// ---- a Mass by the name of its feast, with the keyboard alone ----
	await novy();
	await den('turice', 'Zoslanie Ducha Svätého');
	ok((await p.locator('.fakty').first().textContent())?.includes('Glória sa spieva'), 'na Turíce nehovorí, že sa spieva Glória');
	ok((await p.locator('.fakty').first().textContent())?.includes('Krédo sa modlí'), 'na Turíce nehovorí o Kréde');
	rovne(await riadky().then((l) => l.map((x) => x[0])), ['Vstup', 'Pane, zmiluj sa', 'Glória', 'Žalm', 'Sekvencia', 'Aleluja', 'Krédo', 'Obetovanie', 'Svätý', 'Baránok', 'Prijímanie', 'Prijímanie, druhá', 'Poďakovanie', 'Záver'], 'miesta omše');
	ok((await piesen('Vstup')) === 'Príď k nám, Duchu', `na vstup navrhol ${await piesen('Vstup')}`);
	ok((await rd('Vstup').locator('.preco').textContent())?.includes('o Duchu Svätom'), 'pri vstupe nie je dôvod');
	ok((await rd('Vstup').locator('.key-i').textContent()) === 'D', 'pri vstupe nie je tónina');
	const tituly = (await riadky()).map((x) => x[1]);
	ok(new Set(tituly).size === tituly.length, `pieseň je v programe dvakrát: ${tituly.join(', ')}`);
	ok(!tituly.includes('Noc v Betleheme'), 'na Turíce navrhol vianočnú pieseň');
	ok((await rd('Glória').locator('.var').textContent())?.includes('Text sa líši od misála'), 'Glória s iným textom nemá upozornenie');
	ok(!(await rd('Svätý').locator('.var').count()), 'Svätý s textom misála má upozornenie');
	await shot('01-turice');

	// Enter on the day left the keyboard on the first row: down to Obetovanie and on, Space gives another song
	ok(await rd('Vstup').evaluate((r) => r === document.activeElement), 'po výbere dňa nie je klávesnica na prvom riadku');
	for (let i = 0; i < 10; i++) await p.keyboard.press('ArrowDown');
	const pred = await piesen('Prijímanie'), ostatne = async () => (await riadky()).filter(([kde]) => kde !== 'Prijímanie'), predTym = await ostatne();
	await p.keyboard.press('Space');
	await p.waitForFunction((t) => document.querySelector('.prg .rd[data-m=prijimanie] .tit b')?.textContent !== t, pred);
	rovne(await ostatne(), predTym, 'iná pieseň na Prijímaní zmenila aj iný riadok');
	// Enter opens the picker, a number finds the hymn
	await rd('Záver').click({ position: { x: 20, y: 12 } });
	await p.keyboard.press('Enter');
	await p.getByLabel('Hľadať pieseň').fill('250');
	await p.locator('.vyberac [role=option][aria-selected=true]').getByText('JKS 250').waitFor();
	await shot('02-vyber-jks');
	await p.keyboard.press('Enter');
	await rd('Záver').getByText('JKS 250').waitFor();
	// Delete leaves the place out, the button puts it back
	await rd('Poďakovanie').click({ position: { x: 20, y: 12 } });
	await p.keyboard.press('Delete');
	await rd('Poďakovanie').waitFor({ state: 'detached' });
	await p.getByRole('button', { name: 'Vrátiť: Poďakovanie' }).click();
	await rd('Poďakovanie').waitFor();
	await p.keyboard.press('Delete');
	await rd('Poďakovanie').waitFor({ state: 'detached' });
	// a prayer after communion
	await rd('Prijímanie, druhá').click({ position: { x: 20, y: 12 } });
	await p.getByRole('button', { name: 'Pridať modlitbu' }).click();
	await p.getByLabel('Hľadať modlitbu').fill('anjel pana');
	await p.keyboard.press('Enter');
	await rd('Modlitba').getByText('Anjel Pána', { exact: true }).waitFor();
	const pripravene = await riadky();
	// leaving by a link in the app asks first; Zrušiť in the question keeps the programme as it is
	let pyta = '';
	p.once('dialog', (d) => { pyta = d.message(); void d.dismiss(); });
	await p.getByRole('link', { name: 'Zrušiť' }).click();
	await p.waitForTimeout(300);
	ok(pyta.includes('nie je uložený'), `odchod z rozpísaného programu sa nepýta: ${pyta}`);
	rovne(await riadky(), pripravene, 'po otázke o odchode je program iný');
	rovne(pripravene.slice(-3).map((x) => x[0]), ['Prijímanie, druhá', 'Modlitba', 'Záver'], 'koniec programu');
	await shot('03-zmeneny');
	const omsa = await uloz();
	await p.getByRole('heading', { level: 1, name: 'Zoslanie Ducha Svätého' }).waitFor();
	rovne(await riadky(), pripravene, 'uložený program nie je ten pripravený');
	ok((await rd('Modlitba').textContent())?.includes('zvestoval Panne Márii'), 'modlitba nemá celý text');
	await shot('04-ulozeny');

	// opened again: the same lines, also the place left out; one change, saved to the same programme
	await p.getByRole('link', { name: 'Upraviť program' }).click();
	await p.locator('form.prg-act').waitFor();
	rovne(await riadky(), pripravene, 'program otvorený na úpravu nie je ten uložený');
	await p.getByRole('button', { name: 'Vrátiť: Poďakovanie' }).waitFor();
	await p.waitForTimeout(500);
	// a song another line has moves here, that line gets a new proposal, and it can be taken back
	const moja = (await piesen('Vstup'))!;
	await rd('Záver').click({ position: { x: 20, y: 12 } });
	await p.keyboard.press('Enter');
	await p.getByLabel('Hľadať pieseň').fill(moja);
	await p.keyboard.press('Enter');
	await p.getByRole('status').getByText('z miesta Vstup').waitFor();
	// it is said where the person is, at the end of the programme
	const oznam = (await p.getByRole('status').boundingBox())!, naZavere = (await rd('Záver').boundingBox())!;
	ok(oznam.y >= 60 && oznam.y + oznam.height <= naZavere.y && naZavere.y + naZavere.height <= 768, `oznam o presune je na ${oznam.y}, Záver na ${naZavere.y}`);
	ok((await piesen('Záver')) === moja && (await piesen('Vstup')) !== moja, `presunutá pieseň je na Vstupe ${await piesen('Vstup')} a na Závere ${await piesen('Záver')}`);
	rovne((await riadky()).filter(([kde]) => !['Vstup', 'Záver'].includes(kde)), pripravene.filter(([kde]) => !['Vstup', 'Záver'].includes(kde)), 'presun piesne zmenil aj iný riadok');
	await p.getByRole('button', { name: 'Vrátiť moje zmeny' }).click();
	rovne(await riadky(), pripravene, 'presun piesne sa nevrátil');
	// the other mode makes a new proposal: leaving a saved programme with it asks too
	await p.getByRole('radio', { name: 'Liturgické' }).click();
	await p.locator('.prg .rd.jks').nth(1).waitFor();
	pyta = '';
	p.once('dialog', (d) => { pyta = d.message(); void d.dismiss(); });
	await p.getByRole('link', { name: 'Zrušiť' }).click();
	await p.waitForTimeout(300);
	ok(pyta.includes('nie je uložený'), `odchod z uloženého programu s iným módom sa nepýta: ${pyta}`);
	await p.getByRole('button', { name: 'Vrátiť moje zmeny' }).click();
	rovne(await riadky(), pripravene, 'iný mód sa nevrátil');
	await rd('Obetovanie').click({ position: { x: 20, y: 12 } });
	await p.keyboard.press('Enter');
	await p.getByLabel('Hľadať pieseň').fill('klaniam');
	await p.locator('.vyberac [role=option][aria-selected=true]').getByText('Klaniam sa ti', { exact: true }).waitFor();
	await p.keyboard.press('Enter');
	await rd('Obetovanie').getByText('Klaniam sa ti').waitFor();
	ok((await uloz()) === omsa, 'úprava uložila iný program');
	ok((await piesen('Obetovanie')) === 'Klaniam sa ti', 'úprava sa neuložila');
	const ulozene = await riadky();

	// ---- printing and the projector take it in its order ----
	await p.goto(`${base}/manager/${omsa}/tlac?mod=chords`);
	const tlac = (await p.locator('.psong h2').allTextContents()).map((t) => t.replace(/\s+/g, ' '));
	rovne(tlac.length, ulozene.length, 'tlač má iný počet riadkov');
	ulozene.forEach(([kde, t], i) => ok(tlac[i].startsWith(kde) && tlac[i].includes(t), `${i + 1}. na tlači je „${tlac[i]}“, v programe ${kde}: ${t}`));
	ok((await p.locator('.paper').textContent())?.includes('zvestoval Panne Márii'), 'na tlači nie je text modlitby');
	const plocha = await browser.newContext({ viewport: { width: 1280, height: 720 }, serviceWorkers: 'block' });
	const platno = await plocha.newPage();
	platno.on('pageerror', (e) => errors.push(`plátno: ${e}`));
	await platno.goto(`${base}/platno`);
	await platno.waitForURL(/\/platno\/[A-Z2-9]{6}$/);
	await platno.locator('.parovanie .kod').waitFor();
	await p.goto(`${base}/manager/${omsa}`);
	await p.getByRole('link', { name: 'Premietať' }).click();
	await p.getByLabel('Kód z obrazovky').fill(new URL(platno.url()).pathname.split('/').pop()!);
	await p.getByRole('button', { name: 'Pridať plátno' }).click();
	await p.waitForURL(/\/premietanie\/[A-Z2-9]{6}/);
	await p.locator('.mk.zive').waitFor();
	if (!(await p.locator('.piesne li').count())) await p.getByLabel('Program zo spevníka').selectOption(String(omsa));
	const rad = p.locator('.piesne li');
	await rad.filter({ hasText: 'Anjel Pána' }).waitFor();
	const ocakavane = ulozene.filter(([kde]) => !['Žalm', 'Sekvencia', 'Krédo'].includes(kde)).map((x) => x[1]);
	const naRade = (await rad.allTextContents()).map((t) => t.replace(/\s+/g, ' '));
	rovne(naRade.length, ocakavane.length, `na premietanie je ${naRade.join(' | ')}`);
	ocakavane.forEach((t, i) => ok(naRade[i].includes(t), `${i + 1}. na premietanie je „${naRade[i]}“, má byť ${t}`));
	const naPlatne = (t: string) => platno.locator('.platno .slova').filter({ hasText: t }).waitFor({ timeout: 5000 }).catch(() => { throw new Error(`na plátne nie je „${t}“`); });
	await rad.filter({ hasText: 'JKS 250' }).getByRole('button').first().click();
	await p.locator('.slajdy .slajd').first().click();
	await naPlatne('JKS 250');
	await rad.filter({ hasText: 'Anjel Pána' }).getByRole('button').first().click();
	await p.locator('.slajdy .slajd').filter({ hasText: 'zvestoval' }).first().click();
	await naPlatne('Anjel Pána zvestoval Panne Márii');
	await shot('05-premietanie');
	await shot('06-platno', platno);
	await plocha.close();

	// ---- Good Friday has no Mass ----
	await novy();
	await den('velky piatok', 'Veľký piatok');
	await p.getByRole('heading', { name: 'sa svätá omša neslávi' }).waitFor();
	ok(!(await p.getByRole('button', { name: /Uložiť program/ }).count()), 'na Veľký piatok sa dá uložiť omša');
	await shot('07-velky-piatok');

	// ---- a song added under an added one is there once, also on a day without the row above them ----
	await novy();
	await den('turice', 'Zoslanie Ducha Svätého');
	await rd('Krédo').click({ position: { x: 20, y: 12 } });
	for (const n of ['250', '236']) {
		await p.getByRole('button', { name: 'Pridať pieseň' }).click();
		await p.getByLabel('Hľadať pieseň').fill(n);
		await p.locator('.vyberac [role=option][aria-selected=true]').getByText(`JKS ${n}`).waitFor();
		await p.keyboard.press('Enter');
		await p.locator('.prg .rd').filter({ hasText: `JKS ${n}` }).waitFor();
	}
	rovne((await riadky()).slice(6, 10).map((x) => x[0]), ['Krédo', 'Pieseň', 'Pieseň', 'Obetovanie'], 'pridané piesne nie sú pod Krédom');
	await den('popolcova streda', 'Popolcová streda');
	const bezKreda = (await riadky()).map((x) => x[0]);
	ok(!bezKreda.includes('Krédo'), 'Popolcová streda má Krédo');
	rovne(bezKreda.slice(-3), ['Záver', 'Pieseň', 'Pieseň'], 'pridané piesne v deň bez Kréda');
	for (const n of ['250', '236']) ok((await p.locator('.prg .rd').filter({ hasText: `JKS ${n}` }).count()) === 1, `JKS ${n} nie je v programe raz`);
	ok(!errors.length, `chyby po zmene dňa: ${errors.join(' | ')}`);

	// ---- a Mass with liturgical songs takes hymns by number ----
	await novy();
	await p.getByRole('radio', { name: 'Liturgické' }).click();
	await p.locator('.prg .rd.jks').first().waitFor();
	ok((await p.locator('.prg .rd.jks').count()) >= 3, 'liturgická omša nemá aspoň tri čísla JKS');
	ok(/^JKS \d+$/.test((await p.locator('.prg .rd.jks .aut').first().textContent())!.trim()), 'číslo JKS nie je vidieť');
	await shot('08-liturgicke');

	// ---- an evening of worship: its length, prayers with their words, a key that follows on ----
	await novy();
	await p.getByRole('radio', { name: 'Večerné chvály' }).click();
	await rd('Otvorenie').waitFor();
	ok(/\b(5[6-9]|6[0-4]) minút/.test((await p.locator('.suhrn').textContent())!), `hodinové chvály majú ${await p.locator('.suhrn').textContent()}`);
	await p.getByRole('radio', { name: '30' }).click();
	ok(/\b(2[7-9]|3[0-3]) minút/.test((await p.locator('.suhrn').textContent())!), `polhodinové chvály majú ${await p.locator('.suhrn').textContent()}`);
	await p.getByRole('radio', { name: '60' }).click();
	ok((await p.locator('.prg .rd.modlitba').count()) >= 2, 'večerné chvály nemajú modlitby');
	const posunuta = p.locator('.prg .rd').filter({ hasText: 'aby nadviazala' }).first();
	await posunuta.waitFor();
	const [, ktora, ton] = await posunuta.evaluate((r) => ['', r.querySelector('.tit b')!.textContent!, r.querySelector('.key-i')!.textContent!]);
	ok((await posunuta.locator('.preco').textContent())?.includes(`z E do ${ton}`), `posunutá pieseň nehovorí z čoho do čoho: ${await posunuta.locator('.preco').textContent()}`);
	await p.getByLabel('Názov').fill('Chvály na skúšku');
	const vecer = await riadky();
	await posunuta.scrollIntoViewIfNeeded();
	await shot('09-vecerne');
	const chvaly = await uloz();
	await p.getByRole('heading', { level: 1, name: 'Chvály na skúšku' }).waitFor();
	rovne(await riadky(), vecer, 'uložené chvály nie sú tie pripravené');
	// the song opened from the programme is in that key, outside of it in its own
	const href = await p.getByRole('link', { name: ktora }).getAttribute('href');
	await p.goto(base + href!.replace('/lyrics/', '/chords/'));
	const znie = () => p.getByRole('group', { name: 'Tónina' }).locator('.now b').textContent();
	ok((await znie()) === ton, `${ktora} z programu znie v ${await znie()}, má byť ${ton}`);
	ok((await p.locator('.fitbox pre b').first().textContent())?.trim() === ton, 'akordy nie sú v tónine programu');
	// another browser: this tab remembers the list the song was opened from
	const inde = await browser.newContext({ serviceWorkers: 'block' });
	const sama = await inde.newPage();
	await sama.goto(base + href!.replace('/lyrics/', '/chords/').replace(/\?.*/, ''));
	const jej = await sama.getByRole('group', { name: 'Tónina' }).locator('.now b').textContent();
	ok(jej === 'E', `${ktora} mimo programu znie v ${jej}`);
	await inde.close();
	// set to another key by a person on the song's page: the programme keeps it, also after it is opened and saved again
	await p.goto(base + href!.replace('/lyrics/', '/chords/'));
	await p.waitForTimeout(800);
	await p.getByRole('button', { name: 'O poltón vyššie' }).click();
	await p.getByRole('button', { name: /^Uložiť .* do spevníka$/ }).click();
	await p.getByRole('button', { name: /^Uložiť .* do spevníka$/ }).waitFor({ state: 'detached' });
	const rucne = await znie();
	await p.goto(`${base}/manager/${chvaly}/program`);
	await p.locator('form.prg-act').waitFor();
	await p.waitForTimeout(800);
	ok((await riadky()).find((x) => x[1] === ktora)?.[2] === rucne, 'úprava programu nemá tóninu z piesne');
	await uloz();
	ok((await riadky()).find((x) => x[1] === ktora)?.[2] === rucne, 'uloženie programu stratilo tóninu z piesne');

	// ---- Prehľad lists both, the next one first, apart from the songbooks ----
	await p.goto(`${base}/manager`);
	const tab = p.locator('table.programy');
	await tab.getByRole('link', { name: 'Zoslanie Ducha Svätého' }).waitFor();
	await tab.getByRole('link', { name: 'Chvály na skúšku' }).waitFor();
	ok(!(await p.locator('table.books:not(.programy)').getByText('Chvály na skúšku').count()), 'program je aj medzi spevníkmi');
	const dni = (await tab.locator('td.num').allTextContents()).map((t) => t.split('.').map((x) => x.trim().padStart(2, '0')).reverse().join('-'));
	rovne(dni, dni.toSorted(), 'najbližší program nie je hore');
	await shot('10-prehlad');

	// ---- where a song fits: said on its page, and the next proposal goes by it ----
	await novy();
	await den('turice', 'Zoslanie Ducha Svätého');
	ok((await piesen('Záver')) === 'Idem do sveta', `pred opravou je na záver ${await piesen('Záver')}`);
	await p.goto(`${base}/lyrics/song/990112`);
	await p.locator('dd').filter({ hasText: 'omša (záver), chvály (poslanie)' }).getByRole('link', { name: 'Opraviť' }).click();
	await p.getByRole('heading', { name: 'Na čo sa hodí Idem do sveta' }).waitFor();
	await p.waitForTimeout(800);
	await p.getByRole('button', { name: /záver/ }).click();
	await p.getByRole('button', { name: 'obetovanie' }).click();
	await shot('11-na-co-sa-hodi');
	await p.keyboard.press('Control+s');
	await p.locator('dd').filter({ hasText: 'omša (obetovanie), chvály (poslanie)' }).waitFor();
	await novy();
	await den('turice', 'Zoslanie Ducha Svätého');
	ok((await piesen('Záver')) !== 'Idem do sveta', 'návrh nevie o oprave pri piesni');

	// ---- a phone: everything fits the width ----
	const mobil = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
	await mobil.addCookies([{ name: 'ps_session', value: process.env.PS_COOKIE!, url: base }]);
	const m = await mobil.newPage();
	m.on('pageerror', (e) => errors.push(`mobil: ${e}`));
	for (const [url, meno] of [['/manager/novy-program', '12-mobil-novy'], [`/manager/${omsa}`, '13-mobil-program'], ['/lyrics/song/990112/zaradenie', '14-mobil-hodi-sa']] as const) {
		await m.goto(base + url);
		await m.waitForTimeout(500);
		const sirka = await m.evaluate(() => document.documentElement.scrollWidth);
		ok(sirka <= 390, `${url} je na mobile široká ${sirka}`);
		await shot(meno, m);
	}
	await mobil.close();

	// ---- removed after a question, the songs stay ----
	await p.goto(`${base}/manager/${chvaly}/program`);
	await p.waitForTimeout(800);
	let otazka = '';
	p.once('dialog', (d) => { otazka = d.message(); void d.dismiss(); });
	await p.getByRole('button', { name: 'Odstrániť program' }).click();
	ok(otazka.includes('Chvály na skúšku'), `otázka: ${otazka}`);
	ok((await p.goto(`${base}/manager/${chvaly}`))?.status() === 200, 'po Zrušiť je program preč');
	await p.goto(`${base}/manager/${chvaly}/program`);
	await p.waitForTimeout(800);
	// with a change nobody saved in it: one question is enough
	await rd('Otvorenie').click({ position: { x: 20, y: 12 } });
	await p.keyboard.press('Delete');
	await rd('Otvorenie').waitFor({ state: 'detached' });
	const otazky: string[] = [], odpovedz = (d: Dialog) => { otazky.push(d.type()); void d.accept(); };
	p.on('dialog', odpovedz);
	await p.getByRole('button', { name: 'Odstrániť program' }).click();
	await p.waitForURL((u) => u.pathname === '/manager');
	p.off('dialog', odpovedz);
	rovne(otazky, ['confirm'], 'odstránenie programu sa pýta inak ako raz');
	ok(!(await p.locator('table.programy').getByText('Chvály na skúšku').count()), 'odstránený program je na Prehľade');
	ok((await p.goto(`${base}/manager/${chvaly}`))?.status() === 404, 'odstránený program sa otvorí');
	ok((await p.goto(base + href!.replace(/\?.*/, '')))?.status() === 200, 's programom zmizla aj pieseň');

	ok(!errors.length, `chyby na stránke: ${errors.join('; ')}`);
} finally {
	await browser.close();
}

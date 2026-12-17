// features/spolocenstva.md with everyone it takes: tester on a computer, another person who comes by the invitation, the
// notebook by the projector, a musician and a tablet without accounts. Run through features/run.ts, which gives PS_BASE,
// PS_COOKIE (tester), PS_COOKIE_DRUHY and PS_OUT and seeds the community „Zbor na skúšku“ with tester in it and the
// songbook „Omša na skúšku“ (9901: 990020, 990021) without a community.
import path from 'node:path';
import { chromium, type BrowserContextOptions, type Page } from 'playwright-core';

const base = process.env.PS_BASE!;
const out = process.env.PS_OUT!;
const ok = (cond: unknown, what: string) => {
	if (!cond) throw new Error(what);
};
const rovne = (a: unknown, b: unknown, what: string) => ok(JSON.stringify(a) === JSON.stringify(b), `${what}:\n  je   ${JSON.stringify(a)}\n  malo ${JSON.stringify(b)}`);
const shot = (p: Page, name: string) => p.screenshot({ path: path.join(out, `spolocenstva-${name}.png`), animations: 'disabled' });

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? '/usr/bin/chromium', args: ['--password-store=basic'] });
try {
	const errors: string[] = [];
	const clovek = async (kto: string, cookie: string | undefined, o: BrowserContextOptions) => {
		const ctx = await browser.newContext(o);
		if (cookie) await ctx.addCookies([{ name: 'ps_session', value: cookie, url: base }]);
		const page = await ctx.newPage();
		page.setDefaultTimeout(15_000);
		page.on('pageerror', (e) => errors.push(`${kto}: ${e}`));
		return page;
	};
	const POCITAC = { viewport: { width: 1366, height: 768 }, serviceWorkers: 'block' } as const;
	const p = await clovek('počítač', process.env.PS_COOKIE, POCITAC);

	// ---- a community: made by its name, people by name or by the invitation, one person in more of them ----
	await p.goto(`${base}/manager`);
	await p.getByRole('link', { name: 'Spoločenstvá a miesta' }).click();
	await p.getByLabel('Nové spoločenstvo').fill('Mládež na skúšku');
	await p.getByRole('button', { name: 'Založiť spoločenstvo' }).click();
	await p.waitForURL(/\/spolocenstva\/\d+$/);
	const mladez = new URL(p.url()).pathname;
	await p.getByRole('heading', { level: 1, name: 'Mládež na skúšku' }).waitFor();
	await p.waitForTimeout(500);
	await p.getByLabel('Pridať človeka').fill('Janka');
	await p.getByRole('button', { name: 'Pridať', exact: true }).click();
	await p.locator('.ludia li').filter({ hasText: 'Janka' }).getByText('bez účtu').waitFor();
	const pozvanka = await p.getByLabel('Odkaz, ktorým sa človek pridá sám').inputValue();
	const druhy = await clovek('druhý človek', process.env.PS_COOKIE_DRUHY, POCITAC);
	ok((await druhy.goto(`${base}/manager/9901/upravit`))?.status() === 403, 'cudzí spevník sa dá upravovať');
	for (const odkaz of [pozvanka, `${base}/pozvanka/skusobnapozvanka`]) {
		await druhy.goto(odkaz.replace(/^https?:\/\/[^/]+/, base));
		await druhy.getByRole('button', { name: 'Pridať sa ako Druhý človek' }).click();
		await druhy.waitForURL(/\/spolocenstva\/\d+$/);
	}
	await druhy.goto(`${base}/spolocenstva`);
	ok((await druhy.getByText('si členom').count()) === 2, 'človek nie je v dvoch spoločenstvách naraz');
	await p.reload();
	rovne((await p.locator('.ludia .kto b').allTextContents()).toSorted(), ['Druhý človek', 'Janka', 'Tester'], 'ľudia spoločenstva');
	await shot(p, '01-spolocenstvo');

	// ---- a songbook needs a community; without a place it is „prenosný“ ----
	await p.goto(`${base}/manager/novy`);
	await p.getByLabel('Názov', { exact: true }).fill('Prenosný na skúšku');
	ok((await p.getByRole('combobox', { name: 'Spoločenstvo' }).inputValue()) === '', 'pri dvoch spoločenstvách je jedno vybrané samo');
	await p.getByRole('button', { name: /^Uložiť/ }).click();
	await p.getByRole('alert').getByText('Vyber spoločenstvo').waitFor();
	ok(new URL(p.url()).pathname === '/manager/novy', 'spevník sa uložil bez spoločenstva');
	await p.getByRole('combobox', { name: 'Spoločenstvo' }).selectOption({ label: 'Zbor na skúšku' });
	await p.getByLabel('Pridať pieseň').fill('idem do sveta');
	await p.getByRole('button', { name: 'Pridať Idem do sveta' }).click();
	await shot(p, '02-novy-spevnik');
	await p.getByRole('button', { name: /^Uložiť/ }).click();
	await p.waitForURL(/\/manager\/\d+$/);
	rovne((await p.locator('.patri').textContent())?.trim(), 'Zbor na skúšku, prenosný', 'spevník bez miesta');

	// ---- an old songbook gets a community and a new place in one go ----
	await p.goto(`${base}/manager/9901/upravit`);
	await p.waitForTimeout(500);
	await p.getByRole('combobox', { name: 'Spoločenstvo' }).selectOption({ label: 'Zbor na skúšku' });
	await p.getByRole('combobox', { name: 'Miesto' }).selectOption({ label: 'Nové miesto…' });
	await p.getByLabel('Meno nového miesta').fill('Kostol na skúšku');
	await p.getByRole('button', { name: /^Uložiť/ }).click();
	await p.waitForURL(/\/manager\/9901$/);
	rovne((await p.locator('.patri').textContent())?.trim(), 'Zbor na skúšku, Kostol na skúšku', 'spevník s miestom');
	// every member changes the songbook now, whoever made it
	ok((await druhy.goto(`${base}/manager/9901/upravit`))?.status() === 200, 'člen spoločenstva nesmie upraviť jeho spevník');

	// ---- the notebook by the projector becomes the projector of the place and remembers it ----
	await p.getByRole('link', { name: 'Kostol na skúšku', exact: true }).click();
	await p.waitForURL(/\/miesta\/\d+$/);
	const miesto = new URL(p.url()).pathname;
	const notebook = await clovek('notebook', process.env.PS_COOKIE, { viewport: { width: 1280, height: 720 }, serviceWorkers: 'block' });
	await notebook.goto(base + miesto);
	await notebook.getByRole('button', { name: 'Premietať z tohto zariadenia' }).click();
	await notebook.waitForURL(/\/platno\/[A-Z2-9]{6}$/);
	const kod = new URL(notebook.url()).pathname.split('/').pop()!;
	await notebook.locator('.platno:not(.volne)').waitFor();
	await p.waitForTimeout(500);
	await p.reload();
	// the songbook of the place is ready on it from the start
	await p.locator('.stav-p').getByText(/počítač s Linuxom, obrazovka je zapnutá\.\s+Pripravené je Omša na skúšku\./).waitFor();
	await shot(p, '03-miesto');

	// ---- Premietať at the songbook: its songs in its order, on the projector of its place, nothing to choose ----
	await p.goto(`${base}/manager/9901`);
	await p.getByRole('link', { name: 'Premietať: Kostol na skúšku' }).click();
	await p.waitForURL(new RegExp(`/premietanie/${kod}`));
	await p.locator('.piesne li').nth(1).waitFor();
	rovne((await p.locator('.piesne .t').allTextContents()).map((t) => t.replace(/Tester$/, '').trim()), ['Premietaná', 'Záverečná'], 'piesne na premietači');
	const naPlatne = (page: Page, text: string, kde: string) => page.locator('.platno .slova').filter({ hasText: text }).waitFor({ timeout: 8000 })
		.catch(async () => { throw new Error(`${kde}: nie je tam „${text}“, je „${await page.locator('.platno').innerText()}“`); });
	// a picture waits until the words that came are whole and the ones that left are gone
	const cele = (page: Page) => page.waitForFunction(() => {
		const l = [...document.querySelectorAll('.platno .slova')];
		return l.length === 1 && getComputedStyle(l[0]).opacity === '1';
	});
	await p.locator('.slajdy .slajd').nth(1).click();
	await naPlatne(notebook, 'Prvá sloha ide takto', 'notebook');
	await cele(notebook);
	await shot(notebook, '04-platno');

	// ---- a musician sees the song with chords and the lines that are on; their own browsing moves nothing ----
	const hud = await clovek('hudobník', undefined, { viewport: { width: 1180, height: 820 }, serviceWorkers: 'block' });
	await hud.goto(`${base}/platno/${kod}/hudobnik`);
	await hud.getByRole('heading', { name: 'Premietaná' }).waitFor();
	await hud.locator('.r.teraz').first().waitFor();
	rovne((await hud.locator('.r.teraz').allTextContents()).map((t) => t.trim()), ['1. C          G', 'Prvá sloha ide takto', 'Am         F', 'a má aj druhý riadok'], 'označené riadky s akordmi');
	ok((await hud.locator('pre b').count()) > 2, 'akordy nie sú zvýraznené');
	await p.getByRole('button', { name: /^Ďalej/ }).click();
	await hud.locator('.r.teraz').getByText('Toto je refrén piesne').waitFor();
	await shot(hud, '05-hudobnik');
	await hud.getByRole('button', { name: 'Ďalšia' }).click();
	await hud.getByRole('heading', { name: 'Záverečná' }).waitFor();
	await naPlatne(notebook, 'Toto je refrén piesne', 'notebook, keď hudobník listuje');
	await hud.getByRole('button', { name: /^Späť na pieseň/ }).click();
	await hud.getByRole('heading', { name: 'Premietaná' }).waitFor();

	// ---- the musician leads the plátno: a key or the clicker moves the words and the marked lines together ----
	const vediem = hud.getByRole('button', { name: 'Vediem plátno' });
	await vediem.click();
	rovne(await vediem.getAttribute('aria-pressed'), 'true', 'Vediem plátno je zapnuté');
	await hud.keyboard.press('PageUp');
	await naPlatne(notebook, 'Prvá sloha ide takto', 'notebook, keď hudobník stlačil PageUp');
	await hud.locator('.r.teraz').getByText('Prvá sloha ide takto').waitFor();
	// looking at another song still leaves the plátno alone; Ďalej goes on from what is on the plátno
	await hud.getByRole('button', { name: 'Ďalšia' }).click();
	await hud.getByRole('heading', { name: 'Záverečná' }).waitFor();
	await hud.waitForTimeout(600);
	await naPlatne(notebook, 'Prvá sloha ide takto', 'notebook, keď vedúci hudobník len nazrel');
	await hud.getByRole('button', { name: 'Ďalej', exact: true }).click();
	await hud.getByRole('heading', { name: 'Premietaná' }).waitFor();
	await naPlatne(notebook, 'Toto je refrén piesne', 'notebook po Ďalej hudobníka');
	await hud.locator('.r.teraz').getByText('Toto je refrén piesne').waitFor();
	// remembered after a reload; switched off, the keys only look again
	await hud.reload();
	await hud.locator('.r.teraz').first().waitFor();
	rovne(await vediem.getAttribute('aria-pressed'), 'true', 'Vediem plátno po načítaní');
	await shot(hud, '05b-hudobnik-vedie');
	await vediem.click();
	await hud.keyboard.press('ArrowRight');
	await hud.getByRole('heading', { name: 'Záverečná' }).waitFor();
	await hud.waitForTimeout(600);
	await naPlatne(notebook, 'Toto je refrén piesne', 'notebook, keď hudobník bez vedenia listuje');
	await hud.keyboard.press('Escape');
	await hud.getByRole('heading', { name: 'Premietaná' }).waitFor();

	// ---- a tablet without an account takes the place over; the notebook says so, also after it is turned on again ----
	const tablet = await clovek('tablet', undefined, { viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true });
	await tablet.goto(`${base}/platno/${kod}?premietac`);
	await naPlatne(tablet, 'Toto je refrén piesne', 'tablet');
	await notebook.getByText('premieta iné zariadenie').waitFor();
	await notebook.reload();
	await notebook.getByText('premieta iné zariadenie').waitFor();
	await shot(notebook, '06-notebook-uz-nie');
	await p.goto(base + miesto);
	await p.locator('.stav-p').getByText('Premieta počítač s Linuxom').waitFor();
	// its home screen icon opens on this plátno
	const manifest = await (await fetch(base + (await tablet.locator('link[rel=manifest]').getAttribute('href')))).json() as { name: string; start_url: string; display: string };
	rovne([manifest.name, manifest.start_url, manifest.display], ['Premietanie, Kostol na skúšku', `/platno/${kod}?premietac=1`, 'fullscreen'], 'manifest plátna');

	// ---- touch: right goes on, left goes back, the top edge is the menu ----
	await tablet.touchscreen.tap(900, 500);
	await naPlatne(tablet, 'Druhá sloha ide inak', 'ťuknutie vpravo');
	await tablet.touchscreen.tap(100, 500);
	await naPlatne(tablet, 'Toto je refrén piesne', 'ťuknutie vľavo');
	const menu = tablet.getByRole('dialog', { name: 'Ponuka plátna' });
	await tablet.touchscreen.tap(600, 20);
	await menu.getByText('Pripravené aj bez internetu.').waitFor({ timeout: 60_000 });
	await shot(tablet, '07-tablet-ponuka');

	// ---- a church without a signal: the tablet starts again, picks another songbook of the place and projects it ----
	await tablet.context().setOffline(true);
	await tablet.goto(`${base}/platno/${kod}?premietac=1`);
	if (!(await menu.count())) await tablet.touchscreen.tap(600, 20);
	await menu.getByText('Teraz je zariadenie bez spojenia').waitFor();
	await menu.getByRole('button', { name: /Prenosný na skúšku/ }).tap();
	await menu.getByRole('button', { name: /Idem do sveta/ }).waitFor();
	await shot(tablet, '08-bez-internetu-vyber');
	await menu.getByRole('button', { name: 'Premietať', exact: true }).tap();
	await tablet.touchscreen.tap(900, 500);
	await naPlatne(tablet, 'Idem do sveta s tvojím slovom', 'tablet bez internetu');
	await cele(tablet);
	await shot(tablet, '09-bez-internetu-slova');
	// turned off and on in the middle of the song: still there
	await tablet.goto(`${base}/platno`);
	await tablet.waitForURL(new RegExp(`/platno/${kod}$`));
	await naPlatne(tablet, 'Idem do sveta s tvojím slovom', 'tablet bez internetu po novom otvorení');

	// ---- the signal is back: the controller shows where the tablet is, the tablet gets the songbook changed meanwhile ----
	await p.goto(`${base}/manager/9901/upravit`);
	await p.waitForTimeout(500);
	await p.getByLabel('Názov', { exact: true }).fill('Omša s novým menom');
	await p.getByRole('button', { name: /^Uložiť/ }).click();
	await p.waitForURL(/\/manager\/9901$/);
	await tablet.context().setOffline(false);
	await p.goto(`${base}/premietanie/${kod}`);
	await p.getByRole('heading', { level: 1, name: 'Idem do sveta' }).waitFor({ timeout: 20_000 });
	await p.locator('.slajd[aria-current]').getByText('na plátne').waitFor();
	await tablet.reload();
	await naPlatne(tablet, 'Idem do sveta s tvojím slovom', 'tablet po návrate siete');
	if (!(await menu.count())) await tablet.touchscreen.tap(600, 20);
	await menu.getByRole('button', { name: /Omša s novým menom/ }).waitFor();
	await menu.getByRole('button', { name: 'Premietať', exact: true }).tap();

	// ---- another programme while words are on asks first; Zrušiť keeps them ----
	let otazka = '';
	p.once('dialog', (d) => { otazka = d.message(); void d.dismiss(); });
	await p.goto(`${base}/manager/9901`);
	await p.getByRole('link', { name: 'Premietať: Kostol na skúšku' }).click();
	await p.waitForURL(new RegExp(`/premietanie/${kod}$`));
	await p.getByRole('heading', { level: 1, name: 'Idem do sveta' }).waitFor();
	ok(otazka.includes('Na plátne sú práve slová'), `otázka pred iným programom: „${otazka}“`);

	// ---- the order changes while the tablet has no signal: the song that is on stays on ----
	const prenosny = (await p.request.get(`${base}/platno/${kod}/stav?raz`).then((r) => r.json()) as { kniha: number }).kniha;
	const bezSignalu = async (preco: string) => {
		await tablet.context().setOffline(true);
		await tablet.locator('.bez').waitFor().catch(() => { throw new Error(`tablet nevie, že je bez signálu (${preco})`); });
	};
	await bezSignalu('iné poradie');
	await tablet.touchscreen.tap(100, 500);
	await tablet.touchscreen.tap(900, 500);
	await p.goto(`${base}/manager/${prenosny}/upravit`);
	await p.waitForTimeout(500);
	await p.getByLabel('Pridať pieseň').fill('premietaná');
	await p.getByRole('button', { name: 'Pridať Premietaná' }).click();
	await p.getByRole('button', { name: /^Premietaná.* vyššie$/ }).click();
	await p.getByRole('button', { name: /^Uložiť/ }).click();
	await p.waitForURL(new RegExp(`/manager/${prenosny}$`));
	const stav = () => p.request.get(`${base}/platno/${kod}/stav?raz`).then((r) => r.json()) as Promise<{ queue: number[]; pos: { song: number; step: number }; zariadenie: { meno: string } }>;
	rovne((await stav()).queue.indexOf(990020), 0, 'premietaná nie je prvá');
	// every word the tablet shows from now on, so that a blink of another song is seen too
	await tablet.evaluate(() => {
		const w = window as unknown as { videne: string[] };
		w.videne = [];
		new MutationObserver(() => w.videne.push([...document.querySelectorAll('.platno .slova')].map((x) => x.textContent).join('|'))).observe(document.querySelector('.platno')!, { childList: true, subtree: true, characterData: true });
	});
	await tablet.context().setOffline(false);
	await tablet.locator('.bez').waitFor({ state: 'detached', timeout: 20_000 });
	await p.waitForFunction(async ([u]) => (await (await fetch(u)).json()).pos.song === 1, [`${base}/platno/${kod}/stav?raz`]);
	await naPlatne(tablet, 'Idem do sveta s tvojím slovom', 'tablet po návrate siete s iným poradím');
	ok(!(await tablet.evaluate(() => (window as unknown as { videne: string[] }).videne)).some((t) => !t.split('|').every((x) => x.includes('Idem do sveta'))), 'na tablete po návrate siete prebliklo niečo iné');
	// the menu has the changed songbook without opening the page again
	await tablet.touchscreen.tap(600, 20);
	await menu.getByRole('button', { name: /Prenosný na skúšku.*2 piesne/ }).waitFor();
	await menu.getByRole('button', { name: 'Premietať', exact: true }).tap();

	// ---- the notebook takes over while the tablet has no signal: what the tablet did meanwhile is not for the plátno ----
	await bezSignalu('prevzatie');
	await tablet.touchscreen.tap(100, 500);
	await notebook.getByRole('button', { name: 'Premietať z tohto zariadenia' }).click();
	await naPlatne(notebook, 'Idem do sveta s tvojím slovom', 'notebook po výpadku tabletu');
	await tablet.context().setOffline(false);
	await tablet.getByText('premieta iné zariadenie').waitFor({ timeout: 20_000 });
	await tablet.waitForTimeout(4000);
	await naPlatne(notebook, 'Idem do sveta s tvojím slovom', 'notebook po návrate tabletu');
	// turned on from its icon without a signal, then the notebook again: the tablet does not take the place from it
	await tablet.context().setOffline(true);
	await tablet.goto(`${base}/platno/${kod}?premietac=1`);
	await tablet.locator('.platno').waitFor();
	await tablet.waitForTimeout(1000);
	await p.goto(`${base}/manager/9901/upravit`);
	await p.waitForTimeout(500);
	await p.getByLabel('Názov', { exact: true }).fill('Omša premenovaná bez signálu');
	await p.getByRole('button', { name: /^Uložiť/ }).click();
	await p.waitForURL(/\/manager\/9901$/);
	await notebook.goto(base + miesto);
	await notebook.getByRole('button', { name: 'Premietať z tohto zariadenia' }).click();
	await notebook.waitForURL(/\/platno\/[A-Z2-9]{6}$/);
	await tablet.context().setOffline(false);
	await tablet.getByText('premieta iné zariadenie').waitFor({ timeout: 20_000 });
	// it started without a signal, so its menu comes from its own copy; a songbook renamed meanwhile is there now
	await tablet.getByRole('button', { name: 'Premietať z tohto zariadenia' }).tap();
	await notebook.getByText('premieta iné zariadenie').waitFor();
	if (!(await menu.count())) await tablet.touchscreen.tap(600, 20);
	await menu.getByRole('button', { name: /Omša premenovaná bez signálu/ }).waitFor();
	await menu.getByRole('button', { name: 'Premietať', exact: true }).tap();

	// ---- back to the notebook with one press ----
	await notebook.getByRole('button', { name: 'Premietať z tohto zariadenia' }).click();
	await naPlatne(notebook, 'Idem do sveta s tvojím slovom', 'notebook znova');
	await tablet.getByText('premieta iné zariadenie').waitFor();

	// ---- the controller on a slow link: Ďalej pressed before the new program came does not skip its song ----
	const daj = (ids: number[]) => p.request.post(`${base}/platno/${kod}/stav`, { data: { op: 'queue', ids } }).then((r) => ok(r.ok(), `program ${ids}: ${r.status()}`));
	await p.goto(`${base}/premietanie/${kod}`);
	await daj([990021]);
	await p.getByRole('heading', { level: 1, name: 'Záverečná' }).waitFor();
	let pusti = () => {};
	let brana = new Promise<void>((r) => (pusti = r));
	let pyta = p.waitForRequest('**/program.json');
	await p.route('**/program.json', async (r) => { await brana; await r.continue(); });
	await daj([990020]);
	await pyta;
	await p.keyboard.press('ArrowRight');
	await p.keyboard.press('ArrowRight');
	pusti();
	await p.getByRole('heading', { level: 1, name: 'Premietaná' }).waitFor();
	rovne((await stav()).pos, { song: 0, step: -1 }, 'ovládač posunul program, ktorý ešte nemal');
	await p.keyboard.press('ArrowRight');
	await p.waitForFunction(async (u) => (await (await fetch(u)).json()).pos.step === 0, `${base}/platno/${kod}/stav?raz`);
	// the same when the new program keeps the song that is on and brings another one after it
	brana = new Promise<void>((r) => (pusti = r));
	pyta = p.waitForRequest('**/program.json');
	const naKonci = (await (await p.request.get(`${base}/platno/${kod}/program.json`)).json() as { songs: { steps: unknown[] }[] }).songs[0].steps.length - 1;
	await p.request.post(`${base}/platno/${kod}/stav`, { data: { op: 'set', pos: { song: 0, step: naKonci } } });
	await daj([990020, 990102, 990021]);
	await pyta;
	for (let i = 0; i < 3; i++) {
		await p.keyboard.press('ArrowRight');
		await p.waitForTimeout(300);
	}
	rovne((await stav()).pos, { song: 1, step: -1 }, 'ovládač preskočil pieseň, ktorá ešte neprišla');
	pusti();
	await p.locator('.slajdy .slajd').filter({ hasText: 'Vchádzame s radosťou do tvojho domu' }).waitFor();
	await p.keyboard.press('ArrowRight');
	await p.waitForFunction(async (u) => { const { pos } = await (await fetch(u)).json(); return pos.song === 1 && pos.step === 0; }, `${base}/platno/${kod}/stav?raz`);
	await p.unroute('**/program.json');

	// ---- who was taken out changes nothing any more; without the community the songbook stays ----
	await p.goto(`${base}/spolocenstva/1`);
	await p.waitForTimeout(500);
	p.once('dialog', (d) => void d.accept());
	await p.getByRole('button', { name: 'Odobrať: Druhý človek' }).click();
	await p.locator('.ludia li').filter({ hasText: 'Druhý človek' }).waitFor({ state: 'detached' });
	ok((await druhy.goto(`${base}/manager/9901/upravit`))?.status() === 403, 'odobratý človek stále upravuje spevník');

	// ---- a phone: everything fits the width ----
	const m = await clovek('mobil', process.env.PS_COOKIE, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
	for (const [url, meno] of [['/spolocenstva', '10-mobil-prehlad'], [mladez, '11-mobil-spolocenstvo'], [miesto, '12-mobil-miesto'], ['/manager/novy', '13-mobil-novy'], ['/premietanie', '14-mobil-premietanie'], [`/platno/${kod}/hudobnik`, '15-mobil-hudobnik']] as const) {
		await m.goto(base + url);
		await m.waitForTimeout(600);
		const sirka = await m.evaluate(() => document.documentElement.scrollWidth);
		ok(sirka <= 390, `${url} je na mobile široká ${sirka}`);
		await shot(m, meno);
	}

	// ---- the community goes, its songbook stays ----
	await p.locator('summary').getByText('Nastavenie spoločenstva').click();
	p.once('dialog', (d) => void d.accept());
	await p.getByRole('button', { name: 'Zrušiť spoločenstvo' }).click();
	await p.waitForURL(/\/spolocenstva$/);
	ok((await p.goto(`${base}/manager/9901`))?.status() === 200 && !(await p.locator('.patri').count()), 'po zrušení spoločenstva spevník nie je, alebo mu stále patrí');
	await p.goto(`${base}/spolocenstva`);
	await shot(p, '16-prehlad');

	ok(!errors.length, `chyby na stránke: ${errors.join('; ')}`);
} catch (e) {
	// what each of them had in front of them when it stopped
	for (const [i, c] of browser.contexts().entries()) for (const page of c.pages()) await shot(page, `chyba-${i}`).catch(() => {});
	throw e;
} finally {
	await browser.close();
}

// features/kde.md: the notebook that is asked where it projects and the phone of the same person that hears of it. Run
// through features/run.ts, which gives PS_BASE, PS_COOKIE (tester) and PS_OUT.
import path from 'node:path';
import { chromium, type Page } from 'playwright-core';
import { base, ok, out, rovne } from './check.ts';

const shot = (p: Page, name: string) => p.screenshot({ path: path.join(out, `kde-${name}.png`), animations: 'disabled' });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? '/usr/bin/chromium', args: ['--password-store=basic'] });
try {
	const errors: string[] = [];
	const zariadenie = async (kto: string, viewport: { width: number; height: number }, o = {}) => {
		const ctx = await browser.newContext({ viewport, ...o });
		await ctx.addCookies([{ name: 'ps_session', value: process.env.PS_COOKIE!, url: base }]);
		const page = await ctx.newPage();
		page.setDefaultTimeout(15_000);
		page.on('pageerror', (e) => errors.push(`${kto}: ${e}`));
		return page;
	};
	const p = await zariadenie('notebook', { width: 1366, height: 768 });
	for (const meno of ['Kostol pri potoku', 'Klubovňa']) {
		await p.goto(`${base}/spolocenstva`);
		await p.getByLabel('Nové miesto').fill(meno);
		await p.getByRole('button', { name: 'Založiť miesto' }).click();
		await p.waitForURL(/\/miesta\/\d+$/);
	}

	// ---- the question; a place nobody projected at yet gets its plátno by the answer ----
	await p.goto(`${base}/premietanie`);
	await p.getByRole('link', { name: 'Premietať z tohto zariadenia' }).click();
	await p.getByRole('heading', { name: 'Kde premietaš?' }).waitFor();
	const mena = () => p.locator('.kde li b').allTextContents();
	rovne((await mena()).filter((m) => m.startsWith('K')), ['Klubovňa', 'Kostol pri potoku'], 'miesta v otázke');
	await shot(p, '01-otazka');
	await p.getByRole('button', { name: /Kostol pri potoku/ }).click();
	await p.waitForURL(/\/platno\/[A-Z0-9]{6}$/);
	const kod = new URL(p.url()).pathname.split('/')[2];
	await p.waitForFunction(() => !!document.fullscreenElement);
	const stav = async () => (await fetch(`${base}/platno/${kod}/stav?raz`)).json() as Promise<{ zariadenie: { id: string } | null }>;
	const ja = await p.evaluate(() => localStorage.getItem('partsheet.zariadenie'));
	for (let i = 0; i < 50 && (await stav()).zariadenie?.id !== ja; i++) await p.waitForTimeout(100);
	rovne((await stav()).zariadenie?.id, ja, 'zariadenie, ktoré premieta');

	// ---- the chords beside it, and the last place comes first the next time ----
	const vedla = await p.context().newPage();
	await vedla.goto(`${base}/platno/akordy`);
	await vedla.waitForURL(`${base}/platno/${kod}/hudobnik`);
	// ---- the phone moves both: a song too long for the screen lies in columns and the part being sung is in view ----
	await vedla.evaluate((k) => fetch(`/platno/${k}/stav`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ op: 'book', id: 9901 }) }), kod);
	await vedla.getByRole('heading', { name: 'Premietaná' }).waitFor();
	await vedla.locator('.stlpec').first().waitFor();
	const naraz = () => vedla.locator('main').evaluate((m) => m.scrollWidth <= m.clientWidth + 1 && m.scrollHeight <= m.clientHeight + 1);
	ok(await naraz(), 'pieseň nie je na notebooku celá naraz');
	const mobil = await p.context().newPage();
	await mobil.goto(`${base}/premietanie/${kod}`);
	for (let i = 0; i < 4; i++) await mobil.getByRole('button', { name: /^Ďalej/ }).click();
	await vedla.locator('.teraz').first().waitFor();
	const vidno = () => vedla.evaluate(() => { const m = document.querySelector('main')!.getBoundingClientRect(), r = document.querySelector('.teraz')!.getBoundingClientRect(); return r.left >= m.left - 1 && r.top >= m.top - 1 && r.bottom <= m.bottom + 1 && r.left < m.right - 40; });
	await vedla.waitForTimeout(600);
	ok(await vidno(), 'časť, ktorá sa spieva, nie je na notebooku vidno');
	await shot(vedla, '03-akordy');
	for (let i = 0; i < 6; i++) await vedla.getByRole('button', { name: 'Väčšie písmo' }).click();
	await vedla.waitForTimeout(600);
	ok(await vidno(), 'pri väčšom písme časť, ktorá sa spieva, nie je vidno');

	// ---- the phone of whoever projects: the whole song in squares over Ďalej, nothing to scroll, another song by its number ----
	await mobil.setViewportSize({ width: 390, height: 700 });
	await mobil.reload();
	await mobil.locator('.slajd[aria-current]').waitFor();
	const zmesti = () => mobil.evaluate(() => ({ y: scrollY, dole: [...document.querySelectorAll('.slajd')].at(-1)!.getBoundingClientRect().bottom, lista: document.querySelector('.lista')!.getBoundingClientRect().top, sirka: document.documentElement.scrollWidth }));
	const cele = async (co: string) => { const z = await zmesti(); ok(z.y === 0 && z.dole <= z.lista && z.sirka <= 390, `${co}: štvorčeky sa na mobil nezmestia: ${JSON.stringify(z)}`); };
	await cele('krátka pieseň');
	await shot(mobil, '04-stvorceky');
	// as long as a real evening: eleven songs, this one of 14 parts, then of 21
	for (const casti of [14, 21]) {
		await mobil.route('**/program.json', async (r) => {
			const res = await r.fetch(), body = await res.json(), kroky = body.songs[0].steps.filter((s: { lines: string[] }) => s.lines.length);
			body.songs = Array.from({ length: 11 }, (_, i) => ({ ...body.songs[i ? 1 : 0], id: body.songs[i ? 1 : 0].id }));
			body.songs[0].steps = Array.from({ length: casti }, (_, i) => kroky[i % kroky.length]);
			await r.fulfill({ response: res, json: body });
		});
		await mobil.reload();
		// the program came with the page; loaded anew it is asked for, and the plátno goes back to where it was
		await mobil.evaluate(async (k) => {
			const posli = (o: object) => fetch(`/platno/${k}/stav`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(o) });
			const { pos } = await (await fetch(`/platno/${k}/stav?raz`)).json();
			await posli({ op: 'book', id: 9901 });
			await posli({ op: 'set', pos });
		}, kod);
		await mobil.locator('.slajd').nth(casti - 1).waitFor();
		await mobil.locator('.cisla button').nth(10).waitFor();
		await cele(`${casti} častí`);
		await shot(mobil, `04-stvorceky-${casti}`);
		await mobil.unroute('**/program.json');
	}
	await mobil.reload();
	await mobil.locator('.slajd[aria-current]').waitFor();

	// ---- the others: from Spevníky without signing in, to a page that goes with the plátno and moves nothing ----
	const hostia = await browser.newContext({ viewport: { width: 390, height: 844 } });
	const h = await hostia.newPage();
	h.on('pageerror', (e) => errors.push(`hosť: ${e}`));
	await h.goto(`${base}/manager`);
	await h.getByText('Práve sa premieta').first().waitFor();
	await shot(h, '05-spevniky');
	await h.getByRole('link', { name: 'Pripojiť sa' }).click();
	await h.waitForURL(/\/platno\/[a-z2-9]{10}\/hudobnik$/);
	await h.locator('.teraz').first().waitFor();
	ok(!(await h.getByRole('button', { name: 'Vediem plátno' }).count()), 'hosť môže viesť plátno');
	const hra = new URL(h.url()).pathname.split('/')[2];
	rovne(await h.evaluate(async (x) => (await fetch(`/platno/${x}/stav`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ op: 'set', blank: true }) })).status, hra), 404, 'hosť pohol plátnom');
	// ---- the second stanza has no chords of its own: whoever plays sees those of the first over it, whoever sings the words ----
	await mobil.locator('.slajd', { hasText: 'Druhá sloha' }).first().click();
	await h.locator('.teraz', { hasText: 'Druhá sloha' }).waitFor();
	rovne(await h.locator('.teraz b').allTextContents().then((l) => l.map((x) => x.trim().replace(/\s+/g, ' '))), ['C G', 'Am F'], 'akordy nad druhou slohou');
	await shot(h, '06-druha-sloha');
	await h.getByRole('button', { name: 'Text', exact: true }).click();
	rovne(await h.locator('main b').count(), 0, 'akordy v texte pre spevákov');
	await h.locator('.teraz', { hasText: 'Druhá sloha' }).waitFor();
	await shot(h, '06-text');
	await h.reload();
	await h.locator('.teraz', { hasText: 'Druhá sloha' }).waitFor();
	rovne(await h.locator('main b').count(), 0, 'voľba Text po otvorení nanovo');
	await h.getByRole('button', { name: 'Akordy', exact: true }).click();
	await mobil.getByRole('button', { name: /^2\. Záverečná/ }).click();
	await h.getByRole('heading', { name: 'Záverečná' }).waitFor();
	await shot(h, '06-host');
	await hostia.close();

	// ---- the QR code on the notebook, over the chords until the words move ----
	await vedla.bringToFront();
	await vedla.getByRole('button', { name: 'QR kód' }).click();
	await vedla.getByRole('img', { name: 'QR kód na akordy' }).waitFor();
	await shot(vedla, '07-qr');
	await mobil.getByRole('button', { name: /^Ďalej/ }).click();
	await vedla.getByRole('dialog').waitFor({ state: 'hidden' });
	await mobil.getByRole('button', { name: 'QR kód na akordy' }).click();
	await mobil.getByRole('img', { name: 'QR kód na akordy' }).waitFor();
	await shot(mobil, '08-qr-mobil');
	await mobil.close();
	await vedla.goto(`${base}/platno/kde`);
	await vedla.getByText('naposledy').waitFor();
	rovne(await vedla.locator('.kde li b').first().textContent(), 'Kostol pri potoku', 'prvé miesto druhýkrát');

	// ---- asked again where there is no signal yet ----
	await vedla.evaluate(async () => { await navigator.serviceWorker.ready; });
	await vedla.waitForFunction(() => !!navigator.serviceWorker.controller);
	await vedla.reload();
	await vedla.getByText('naposledy').waitFor();
	await p.context().setOffline(true);
	await vedla.reload();
	await vedla.getByRole('button', { name: /Kostol pri potoku/ }).waitFor();
	await vedla.getByRole('button', { name: /Kostol pri potoku/ }).click();
	await vedla.waitForURL(`${base}/platno/${kod}`);
	await p.context().setOffline(false);

	// ---- somewhere else: a new code, not the plátno of the last place ----
	await vedla.goto(`${base}/platno/kde`);
	await vedla.getByRole('button', { name: 'Inde, ukáž kód' }).click();
	await vedla.waitForURL(/\/platno\/[A-Z0-9]{6}$/);
	ok(!vedla.url().endsWith(kod), 'Inde otvorilo plátno posledného miesta');

	// ---- the phone: what a message shows and what it says after a projector was turned on ----
	const m = await zariadenie('mobil', { width: 390, height: 844 }, { permissions: ['notifications'] });
	await m.goto(`${base}/premietanie`);
	await m.getByRole('button', { name: 'Zapnúť oznámenia' }).waitFor();
	await shot(m, '02-mobil');
	rovne(await m.evaluate(async () => { const { title, url } = await (await fetch('/premietanie/oznamenia')).json(); return { title, url }; }), { title: 'Premietaš: Kostol pri potoku', url: `/premietanie/${kod}` }, 'čo sa mobil dozvie');
	const zly = await m.evaluate(async () => (await fetch('/premietanie/oznamenia', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: 'http://127.0.0.1:1/x' }) })).status);
	rovne(zly, 400, 'adresa, ktorá nie je služba prehliadača');
	const cdp = await m.context().newCDPSession(m);
	let registrationId = '';
	cdp.on('ServiceWorker.workerRegistrationUpdated', (e) => { registrationId = e.registrations.at(-1)?.registrationId ?? registrationId; });
	await cdp.send('ServiceWorker.enable');
	await m.evaluate(async () => { await navigator.serviceWorker.ready; });
	for (let i = 0; i < 50 && !registrationId; i++) await m.waitForTimeout(100);
	await cdp.send('ServiceWorker.deliverPushMessage', { origin: base, registrationId, data: '' });
	let prislo: string[] = [];
	for (let i = 0; i < 50 && !prislo.length; i++) {
		await m.waitForTimeout(100);
		prislo = await m.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => `${n.title} | ${n.data}`));
	}
	rovne(prislo, [`Premietaš: Kostol pri potoku | /premietanie/${kod}`], 'oznámenie v mobile');

	rovne(errors, [], 'chyby v stránkach');
} finally {
	await browser.close();
}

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

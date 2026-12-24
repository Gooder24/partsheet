// features/kniznica.md in a browser. Run through features/run.ts, which gives PS_BASE and PS_OUT.
// Once with pages from the server and once from the songbook in the phone (the service worker).
import { chromium, type Page } from 'playwright-core';
import { base } from './check.ts';

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? '/usr/bin/chromium', args: ['--password-store=basic'] });
const failures: string[] = [];
const ok = (yes: boolean, what: string) => { if (!yes) failures.push(what); };

/** Where the list stands: how far down, how many rows there are and which song is the first under the top of the screen. */
const kde = (p: Page) => p.evaluate(() => {
	const li = [...document.querySelectorAll('ul.hits > *')];
	return { y: Math.round(scrollY), rows: li.length, song: li.find((x) => x.getBoundingClientRect().top > 60)?.textContent?.trim().slice(0, 40) ?? '' };
});
const vsetky = (p: Page, n: number) => p.waitForFunction((n) => document.querySelectorAll('ul.hits > *').length >= n, n, { timeout: 20000 });
/** Writes down every painted state of the list, so a jump elsewhere on the way is seen too. */
const zapisuj = () => {
	const w = window as unknown as { snimky: string[] };
	w.snimky = [];
	const dalej = () => {
		const rows = document.querySelectorAll('ul.hits > *').length;
		if (rows) w.snimky.push(`${Math.round(scrollY)}/${rows}`);
		requestAnimationFrame(dalej);
	};
	requestAnimationFrame(dalej);
};
const odznova = (p: Page) => p.evaluate(() => { (window as unknown as { snimky: string[] }).snimky = []; });
const snimky = (p: Page) => p.evaluate(() => [...new Set((window as unknown as { snimky: string[] }).snimky)]);

try {
	for (const serviceWorkers of ['block', 'allow'] as const) {
		const ako = serviceWorkers === 'block' ? 'zo servera' : 'z telefónu';
		const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers });
		await ctx.addInitScript(zapisuj);
		const p = await ctx.newPage();
		p.on('pageerror', (e) => failures.push(`${ako}: ${e}`));
		await p.goto(`${base}/chords`);
		if (serviceWorkers === 'allow') {
			await p.waitForFunction(async () => { for (const k of await caches.keys()) if (k.startsWith('spevnik-') && (await (await caches.open(k)).match('/spevnik'))) return true; return false; }, null, { timeout: 60000 });
			await p.goto(`${base}/chords`);
		}
		await vsetky(p, 150);
		await p.evaluate(() => scrollTo(0, document.querySelectorAll('ul.hits > *')[110].getBoundingClientRect().top + scrollY - 200));
		await p.waitForTimeout(300);
		const bolo = await kde(p);
		// a filtered list is shorter than the first rows of the whole one
		const rovnako = async (co: string, blik = false) => {
			await vsetky(p, 112);
			await p.waitForTimeout(500);
			const inde = (await snimky(p)).filter((s) => { const [y, rows] = s.split('/').map(Number); return rows >= 24 && Math.abs(y - bolo.y) > 3; });
			ok(blik || !inde.length, `${ako}, ${co}: bliklo inde: ${inde.join(' ')}`);
			const je = await kde(p);
			console.log(`${ako}, ${co}: ${JSON.stringify(je)}`);
			ok(je.song === bolo.song && Math.abs(je.y - bolo.y) < 3, `${ako}, ${co}: bolo ${JSON.stringify(bolo)}, je ${JSON.stringify(je)}`);
		};

		await p.locator('ul.hits > *').nth(111).locator('a').first().click();
		await p.waitForURL(/\/song\//);
		await odznova(p);
		await p.goBack();
		await rovnako('Späť z piesne');

		await p.reload();
		await rovnako('obnovenie stránky', serviceWorkers === 'block'); // the server sends the first rows only, so they show until the page starts

		await vsetky(p, 150);
		await p.evaluate((y) => scrollTo(0, y), bolo.y);
		await p.waitForTimeout(300);
		await p.locator('ul.hits a[href*="tag="]').first().evaluate((a: HTMLElement) => a.click());
		await p.waitForURL(/tag=/);
		await p.waitForTimeout(500);
		await odznova(p);
		await p.goBack();
		await rovnako('Späť z filtra');

		// a link opens the library at its top, with the first rows only; the rest follow
		await p.goto(`${base}/chords/song/991001`);
		await p.waitForTimeout(300);
		await odznova(p);
		await p.getByRole('link', { name: 'Späť do knižnice' }).click();
		await vsetky(p, 150);
		const prve = (await snimky(p))[0];
		console.log(`${ako}, odkaz do knižnice: prvá obrazovka ${prve}`);
		ok(/^0\/(2[4-9]|[3-9]\d)$/.test(prve), `${ako}: odkaz do knižnice začal na ${prve}`);
		await ctx.close();
	}
} finally {
	await browser.close();
}
for (const f of failures) console.error(`kniznica: ${f}`);
process.exit(failures.length ? 1 : 0);

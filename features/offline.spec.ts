// features/offline.md in a browser. Run through features/run.ts, which gives PS_BASE and PS_OUT.
// Signed out, as the download is: what the phone keeps is the page everyone gets.
import path from 'node:path';
import { chromium, type Page } from 'playwright-core';

const base = process.env.PS_BASE!;
const out = process.env.PS_OUT!;
// editing, signing in, communities and places, Premietanie and Zoznam need the server (service-worker/index.ts)
const NEEDS_SERVER = /\/(upravit|noty|nova|novy|novy-program|program|zaradenie|import|slajdy|prihlasenie|odhlasenie)(\?|$)|^\/(premietanie|spolocenstva|miesta|pozvanka|zoznam)(\/|\?|$)/;
const START = ['/chords', '/lyrics', '/notes', '/manager', '/nastavenia?od=chords'];

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? '/usr/bin/chromium', args: ['--password-store=basic'] });
const failures: string[] = [];
try {
	// the phone: opened once with a signal, then the download is all it has
	const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
	const phone = await ctx.newPage();
	const errors: string[] = [];
	phone.on('pageerror', (e) => errors.push(String(e)));
	// the signal goes in the middle of the first download; once it is back the download goes on and fetches nothing
	// it already has. What the worker downloads: its requests other than the code and pictures it keeps on install.
	let pass = 20;
	const first: string[] = [];
	const again: string[] = [];
	await ctx.route('**/*', (route) => {
		const r = route.request();
		const url = new URL(r.url());
		if (!r.serviceWorker() || /^\/_app\/|\.(?!json$)\w+$/.test(url.pathname)) return route.continue();
		if (pass === Infinity) again.push(url.pathname + url.search);
		else if (pass-- > 0) first.push(url.pathname + url.search);
		else return route.abort('internetdisconnected');
		return route.continue();
	});
	await phone.goto(`${base}/chords`);
	const kept = () => phone.evaluate(async () => {
		for (const k of await caches.keys()) if (k.startsWith('pages-')) return (await (await caches.open(k)).keys()).map((r) => new URL(r.url).pathname + new URL(r.url).search);
		return [];
	});
	for (let i = 0; pass >= 0; i++) {
		if (i > 3000) throw new Error('sťahovanie nedošlo ani do 20 stránok');
		await phone.waitForTimeout(100);
	}
	// what was on its way when the signal went has settled
	await phone.waitForTimeout(2000);
	const before = new Set(await kept());
	pass = Infinity;
	// the songbook is in the phone once the worker kept the list it downloaded by; the open app goes on by itself
	for (let i = 0; !(await kept()).includes('/offline.json'); i++) {
		if (i > 900) throw new Error('spevník sa po výpadku nedostiahol do 15 minút');
		await phone.waitForTimeout(1000);
	}
	const twice = first.filter((k) => k !== '/offline.json' && before.has(k) && again.includes(k));
	console.log(`offline: po výpadku stiahnuté ${first.length} + ${again.length}, znova ${twice.length}`);
	if (twice.length) failures.push(`po výpadku signálu sa znova stiahlo, čo už bolo: ${twice.slice(0, 5).join(', ')}`);
	await ctx.unroute('**/*');
	// a tap on Partsheet with a signal, in Noty: offline it must still go to the mode opened last, not to Noty
	await phone.goto(`${base}/notes`);
	await phone.locator('a.wordmark').click();
	await phone.waitForURL(`${base}/notes`);
	await ctx.setOffline(true);

	// another browser with a signal shows the links and what they open
	const p = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();

	// every link the app shows, from every page it leads to; two of each kind (two songs, two tags, not all of them)
	// href: where it leads (relative ones like the print's ?mod=… resolved), attr: as the page writes it, to tap it
	const links: { href: string; attr: string; from: string }[] = [];
	const perKind = new Map<string, number>();
	const queue = [...START];
	const opened = new Set<string>();
	while (queue.length) {
		const at = queue.shift()!;
		if (opened.has(at)) continue;
		opened.add(at);
		await p.goto(base + at, { waitUntil: 'networkidle' });
		for (const [attr, abs] of await p.$$eval('a[href]', (as) => as.map((a) => [a.getAttribute('href')!, (a as HTMLAnchorElement).href]))) {
			if (!abs.startsWith(base + '/')) continue;
			const href = abs.slice(base.length);
			if (NEEDS_SERVER.test(href)) continue;
			const kind = href.replace(/\d+/g, 'N').replace(/=[^&]*/g, '=');
			if ((perKind.get(kind) ?? 0) >= 2 || links.some((l) => l.href === href)) continue;
			perKind.set(kind, (perKind.get(kind) ?? 0) + 1);
			links.push({ href, attr, from: at });
			queue.push(href);
		}
	}
	if (links.length < 20) throw new Error(`appka ukázala len ${links.length} odkazov`);
	// a programme of the coming days is in the phone like any songbook, with its prayers and hymn numbers
	if (!links.some((l) => l.href === '/manager/9902')) throw new Error('na Prehľade nie je odkaz na program „Chvály bez signálu“');

	// where the app is and what it says, after the same steps with and without a signal
	const seen = async (page: Page) => {
		await page.waitForLoadState('networkidle');
		// the whole page: the songbook a song was opened from is in the side list and the back link, outside <main>
		const text = await page.innerText('body');
		// a font that did not come sets the page in other letters, wider or narrower, and a song wraps elsewhere
		await page.evaluate(() => document.fonts.ready);
		const noFont = await page.evaluate(() => [...document.fonts].filter((f) => f.status === 'error').map((f) => f.family));
		// how many times a song was opened changes on the server while anyone uses it; the phone shows the count it downloaded
		return `${page.url().slice(base.length)}\n${text.replace(/\s+/g, ' ').trim().replace(/Otvorená \d+ krát/, 'Otvorená … krát')}${noFont.length ? `\npísmo neprišlo: ${noFont.join(', ')}` : ''}`;
	};
	const walk = async (p: Page) => {
		const got = new Map<string, string>();
		for (const { href, attr, from } of links) {
			// opened anew in a new tab (a new window, a bookmark: nothing this tab remembers), then tapped in the app; each
			// after the page that shows the link, so "/" goes to the same last mode both times
			await p.goto(base + from);
			const tab = await p.context().newPage();
			await tab.goto(base + href).catch(() => {});
			got.set(`${href} otvorený nanovo`, await seen(tab));
			await tab.close();
			await p.goto(base + from);
			const tapped = await p.locator(`a[href="${attr}"]`).first().click({ timeout: 5000 }).then(() => true, () => false);
			got.set(`${href} kliknutý na ${from}`, tapped ? await seen(p) : `odkaz na ${from} nie je\n${await seen(p)}`);
		}
		return got;
	};
	const online = await walk(p);
	const offline = await walk(phone);
	for (const [what, want] of online) {
		const got = offline.get(what)!;
		if (got === want) continue;
		// from a little before the first place they differ
		let at = 0;
		while (want[at] === got[at]) at++;
		const near = (t: string) => t.slice(Math.max(0, at - 60), at + 140);
		failures.push(`${what}:\n  so signálom: …${near(want)}\n  bez signálu: …${near(got)}`);
	}
	await phone.goto(`${base}/manager`);
	await phone.screenshot({ path: path.join(out, 'offline-spevniky.png') });
	console.log(`offline: ${links.length} odkazov, ${failures.length} rozdielov`);
	if (errors.length) failures.push(`chyby na stránke: ${errors.join('; ')}`);
} finally {
	await browser.close();
}
if (failures.length) {
	console.error(failures.join('\n'));
	process.exit(1);
}

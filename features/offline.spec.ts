// features/offline.md in a browser. Run through features/run.ts, which gives PS_BASE and PS_OUT.
// Signed out, as the download is: what the phone keeps is the page everyone gets.
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { chromium, type Page } from 'playwright-core';
import { base, out } from './check.ts';

// editing, signing in, communities and places, Premietanie and Zoznam need the server (service-worker/index.ts)
const NEEDS_SERVER = /\/(upravit|noty|kontrola|nova|novy|novy-program|program|zaradenie|import|slajdy|prihlasenie|odhlasenie)(\?|$)|^\/(premietanie|spolocenstva|miesta|pozvanka|zoznam)(\/|\?|$)/;
// so many links are walked side by side; every walker has a browser of its own, with its own last mode and its own download
const WALKERS = 4;
// OFFLINE_PART=1/3 walks every third link from the second one on: CI deals the links out to machines, together they are all
const [NTH, PARTS] = (process.env.OFFLINE_PART ?? '0/1').split('/').map(Number);
const START = ['/chords', '/lyrics', '/notes', '/manager', '/nastavenia?od=chords'];

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? '/usr/bin/chromium', args: ['--password-store=basic'] });
const failures: string[] = [];
try {
	const errors: string[] = [];
	const newPhone = async () => {
		const phone = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
		phone.on('pageerror', (e) => errors.push(String(e)));
		return phone;
	};
	const kept = (phone: Page) => phone.evaluate(async () => {
		for (const k of await caches.keys()) if (k.startsWith('spevnik-') && (await (await caches.open(k)).match('/spevnik'))) return true;
		return false;
	});
	const untilKept = async (phone: Page) => {
		for (let i = 0; !(await kept(phone)); i++) {
			if (i > 1200) throw new Error('spevník sa nedostiahol do 2 minút');
			await phone.waitForTimeout(100);
		}
	};
	// one phone loses the signal in the middle of the first download, after one part of the songs; once it is back the
	// download goes on and fetches no song it already has
	const cutShort = async () => {
		const phone = await newPhone();
		const ctx = phone.context();
		// the open app asks again every minute: its clock is moved on instead of waiting
		await phone.clock.install();
		const asked = (url: URL) => url.searchParams.get('id')?.split(',') ?? [];
		const first: string[] = [];
		const again: string[] = [];
		let signal: 'na začiatku' | 'preč' | 'späť' = 'na začiatku';
		await ctx.route('**/spevnik.json*', (route) => {
			const ids = asked(new URL(route.request().url()));
			if (signal === 'späť') again.push(...ids);
			else if (first.length) {
				signal = 'preč';
				return route.abort('internetdisconnected');
			} else first.push(...ids);
			return route.continue();
		});
		await phone.goto(`${base}/chords`);
		for (let i = 0; signal !== 'preč'; i++) {
			if (i > 600) throw new Error('sťahovanie nedošlo k druhej časti piesní');
			await phone.waitForTimeout(100);
		}
		await phone.waitForTimeout(1000);
		if (await kept(phone)) failures.push('spevník bez polovice piesní sa tvári ako celý');
		signal = 'späť';
		const back = await phone.evaluate(() => Date.now());
		// the open app goes on by itself and has it all within two minutes of its clock: four times 25 s moved on and 5 s waited
		for (let i = 0; i < 200 && !again.length; i++) {
			if (i % 50 === 0) await phone.clock.fastForward(25_000);
			await phone.waitForTimeout(100);
		}
		if (!again.length) throw new Error('po výpadku signálu appka do 2 minút nepokračuje v sťahovaní');
		await untilKept(phone);
		if (await phone.evaluate(() => Date.now()) - back > 120_000) failures.push('spevník sa po výpadku nedostiahol do 2 minút');
		const twice = first.filter((id) => again.includes(id));
		console.log(`offline: piesní pred výpadkom ${first.length}, po ňom ${again.length}, znova ${twice.length}`);
		if (twice.length) failures.push(`po výpadku signálu sa znova stiahlo, čo už bolo: ${twice.slice(0, 5).join(', ')}`);
		await ctx.unroute('**/spevnik.json*');
		// what the worker kept by itself is enough to start, without the browser's own cache: a phone clears that one, and a new
		// build that came in the background was never in it
		await (await ctx.newCDPSession(phone)).send('Network.clearBrowserCache');
		await ctx.setOffline(true);
		for (const at of START) {
			const tab = await ctx.newPage();
			await tab.goto(base + at);
			await tab.locator('main').first().waitFor({ timeout: 10_000 }).catch(() => failures.push(`${at} sa bez signálu nespustí z toho, čo si appka uložila sama`));
			await tab.close();
		}
		await ctx.setOffline(false);
		return phone;
	};
	// an answer that refuses, or has songs of a songbook changed meanwhile, stops coming right after it began: the phone knows
	// from the beginning that it is of no use and asks again at once, without waiting for the rest
	const refused = async () => {
		const stuck = http.createServer((req, res) => { res.writeHead(req.url === '/500' ? 500 : 200, { 'content-type': 'application/json', 'x-spevnik': 'iná' }); res.write('['); });
		await new Promise<void>((done) => stuck.listen(0, '127.0.0.1', done));
		const at = `http://127.0.0.1:${(stuck.address() as AddressInfo).port}`, phone = await newPhone();
		let asked = 0;
		await phone.context().route('**/spevnik.json*', (route) => (++asked > 2 ? route.abort() : route.continue({ url: at + (asked === 1 ? '/500' : '/ina') })));
		await phone.goto(`${base}/chords`);
		for (let i = 0; asked < 3 && i < 100; i++) {
			await phone.evaluate(async () => (await navigator.serviceWorker.ready).active!.postMessage({ type: 'sync' }));
			await phone.waitForTimeout(200);
		}
		if (asked < 3) failures.push(`mobil čaká na zvyšok ${asked === 1 ? 'chybovej odpovede' : 'odpovede zo zmeneného spevníka'}`);
		await phone.context().close();
		stuck.closeAllConnections();
		stuck.close();
	};
	const downloaded = async () => {
		const phone = await newPhone();
		await phone.goto(`${base}/chords`);
		await untilKept(phone);
		return phone;
	};
	// the phones of the walk: opened once with a signal, then the download is all they have
	const withoutSignal = async (phone: Page) => {
		await (await phone.context().newCDPSession(phone)).send('Network.clearBrowserCache');
		// a tap on Partsheet with a signal, in Noty: offline it must still go to the mode opened last, not to Noty
		await phone.goto(`${base}/notes`);
		await phone.locator('a.wordmark').click();
		await phone.waitForURL(`${base}/notes`);
		await phone.context().setOffline(true);
		return phone;
	};

	// The phones download beside the search for links: they share nothing but the server.
	// The one whose download was cut short walks too.
	const phonesReady = Promise.all(Array.from({ length: WALKERS }, async (_, w) => withoutSignal(await (w || NTH ? downloaded() : cutShort()))));
	phonesReady.catch(() => {}); // reported where it is awaited
	if (!NTH) await refused();
	// Other browsers with a signal show the links and what they open. Without the service worker: what the server draws is
	// compared, not the phone's own drawing with itself.
	const withSignal = await Promise.all(Array.from({ length: WALKERS }, async () =>
		(await browser.newContext({ viewport: { width: 1366, height: 768 }, serviceWorkers: 'block' })).newPage()));

	// every link the app shows, from every page it leads to; two of each kind (two songs, two tags, not all of them)
	// href: where it leads (relative ones like the print's ?mod=… resolved), attr: as the page writes it, to tap it
	const links: { href: string; attr: string; from: string }[] = [];
	const perKind = new Map<string, number>();
	const opened = new Set<string>();
	for (let round = [...START]; round.length;) {
		round.forEach((at) => opened.add(at));
		const shown: [string, string][][] = [];
		await Promise.all(withSignal.map(async (p, w) => {
			for (let i = w; i < round.length; i += WALKERS) {
				await p.goto(base + round[i], { waitUntil: 'networkidle' });
				shown[i] = await p.$$eval('a[href]', (as) => as.map((a): [string, string] => [a.getAttribute('href')!, (a as HTMLAnchorElement).href]));
			}
		}));
		const next = new Set<string>();
		// in the order of the pages, so the same links are chosen every time
		for (const [i, at] of round.entries()) for (const [attr, abs] of shown[i]) {
			if (!abs.startsWith(base + '/')) continue;
			const href = abs.slice(base.length);
			if (NEEDS_SERVER.test(href)) continue;
			const kind = href.replace(/\d+/g, 'N').replace(/=[^&]*/g, '=');
			if ((perKind.get(kind) ?? 0) >= 2 || links.some((l) => l.href === href)) continue;
			perKind.set(kind, (perKind.get(kind) ?? 0) + 1);
			links.push({ href, attr, from: at });
			if (!opened.has(href)) next.add(href);
		}
		round = [...next];
	}
	if (links.length < 20) throw new Error(`appka ukázala len ${links.length} odkazov`);
	// a programme of the coming days is in the phone like any songbook, with its prayers and hymn numbers
	if (!links.some((l) => l.href === '/manager/9902')) throw new Error('na Prehľade nie je odkaz na program „Chvály bez signálu“');

	// where the app is and what it says, after the same steps with and without a signal
	const seen = async (page: Page) => {
		await page.waitForLoadState('networkidle');
		// the library and a songbook add their rows while the browser is idle; the headings between liturgical songs are not songs
		await page.waitForFunction(() => {
			const rows = document.querySelectorAll('ul.hits > li:not(.cast)').length, all = /(\d+) pies/.exec(document.querySelector('.shell > main > .when')?.textContent ?? '');
			return !document.querySelector('ul.hits') || !all || rows >= Number(all[1]);
		});
		// the whole page: the songbook a song was opened from is in the side list and the back link, outside <main>
		const text = await page.innerText('body');
		// a font that did not come sets the page in other letters, wider or narrower, and a song wraps elsewhere
		await page.evaluate(() => document.fonts.ready);
		const noFont = await page.evaluate(() => [...document.fonts].filter((f) => f.status === 'error').map((f) => f.family));
		// how many times a song was opened changes on the server while anyone uses it; the phone shows the count it downloaded
		return `${page.url().slice(base.length)}\n${text.replace(/\s+/g, ' ').trim().replace(/Otvorená \d+ krát/, 'Otvorená … krát')}${noFont.length ? `\npísmo neprišlo: ${noFont.join(', ')}` : ''}`;
	};
	const mine = links.filter((_, i) => i % PARTS === NTH);
	if (!mine.length) throw new Error(`OFFLINE_PART=${process.env.OFFLINE_PART} nevybral žiadny odkaz`);
	const walk = async (pages: Page[]) => {
		const got = new Map<string, string>();
		await Promise.all(pages.map(async (p, w) => {
			for (const { href, attr, from } of mine.filter((_, i) => i % pages.length === w)) {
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
		}));
		return got;
	};
	const phones = await phonesReady;
	const [phone] = phones;
	const [online, offline] = await Promise.all([walk(withSignal), walk(phones)]);
	// the phone whose first download was cut short kept every song and the rest of the songbook (programmes, songbooks, tags)
	// just as one that downloaded it at once
	if (!NTH) {
		const [cut, whole] = await Promise.all(phones.slice(0, 2).map((p) => p.evaluate(async () => {
			const key = (await caches.keys()).find((k) => k.startsWith('spevnik-'))!;
			const { songs, frame } = await (await (await caches.open(key)).match('/spevnik'))!.json() as { songs: object[]; frame: object };
			// the server counts how many times a song was opened meanwhile
			return [...songs, ...Object.entries(frame)].map((part) => JSON.stringify(part, (k, v) => (k === 'views' ? undefined : v)));
		})));
		console.log(`offline: častí spevníka v mobile po výpadku ${cut.length}, bez výpadku ${whole.length}`);
		const other = whole.filter((part) => !cut.includes(part));
		if (other.length || cut.length !== whole.length) failures.push(`po výpadku signálu je v mobile iný spevník: ${other.length} častí, prvá ${other[0]?.slice(0, 200)}`);
	}
	for (const [what, want] of online) {
		const got = offline.get(what)!;
		if (got === want) continue;
		// from a little before the first place they differ
		let at = 0;
		while (want[at] === got[at]) at++;
		const near = (t: string) => t.slice(Math.max(0, at - 60), at + 140);
		failures.push(`${what}:\n  so signálom: …${near(want)}\n  bez signálu: …${near(got)}`);
	}
	// a page that needs the server says so and leads back, instead of the browser's own error
	const song = links.find((l) => /^\/chords\/song\/\d+$/.test(l.href))!.href;
	for (const at of [`${song}/upravit`, `${song}/kontrola`, '/prihlasenie']) {
		await phone.goto(base + at).catch(() => {});
		if (!(await phone.innerText('body')).includes('Bez signálu')) failures.push(`${at} bez signálu neukáže „Bez signálu“`);
	}
	await phone.goto(`${base}/manager`);
	await phone.screenshot({ path: path.join(out, 'offline-spevniky.png') });
	console.log(`offline: ${mine.length} z ${links.length} odkazov, ${failures.length} rozdielov`);
	if (errors.length) failures.push(`chyby na stránke: ${errors.join('; ')}`);
} finally {
	await browser.close();
}
if (failures.length) {
	console.error(failures.join('\n'));
	process.exit(1);
}

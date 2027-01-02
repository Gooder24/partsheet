// features/premietanie-prenos.md: controller, screen (plátno) and read-only musicians' page connected together.
// Verifies that every move sends at most 1 byte of WebSocket payload in both directions with zero HTTP requests,
// all three pages stay on the same slide, rapid offline moves collapse to the final slide on reconnect, and blocking
// WebSocket falls back cleanly to EventSource + POST.
import { chromium, type Page, type WebSocket as PwWebSocket } from 'playwright-core';
import { base, ok, rovne } from './check.ts';

type Recorded = { dir: 'sent' | 'recv'; bytes: number; binary: boolean };

function trackWs(page: Page, who: string) {
	const frames: Recorded[] = [];
	const sockets: PwWebSocket[] = [];
	page.on('websocket', (ws) => {
		if (!ws.url().includes('/ws')) return;
		sockets.push(ws);
		ws.on('framesent', ({ payload }) => {
			const binary = Buffer.isBuffer(payload);
			frames.push({ dir: 'sent', bytes: binary ? payload.byteLength : Buffer.byteLength(payload, 'utf8'), binary });
		});
		ws.on('framereceived', ({ payload }) => {
			const binary = Buffer.isBuffer(payload);
			frames.push({ dir: 'recv', bytes: binary ? payload.byteLength : Buffer.byteLength(payload, 'utf8'), binary });
		});
	});
	const httpReqs: string[] = [];
	page.on('request', (r) => httpReqs.push(`${who} ${r.method()} ${new URL(r.url()).pathname}`));
	return {
		sockets,
		reset() {
			frames.length = 0;
			httpReqs.length = 0;
		},
		frames,
		httpReqs
	};
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? '/usr/bin/chromium' });
try {
	const errors: string[] = [];

	// 1. Open screen (/platno) and claim it from controller (/premietanie)
	const screenCtx = await browser.newContext({ viewport: { width: 1280, height: 720 }, serviceWorkers: 'block' });
	const screen = await screenCtx.newPage();
	screen.on('pageerror', (e) => errors.push(`plátno: ${e}`));
	const screenLog = trackWs(screen, 'plátno');

	await screen.goto(`${base}/platno`);
	await screen.waitForURL(/\/platno\/[A-Z2-9]{6}$/);
	const kod = new URL(screen.url()).pathname.split('/').pop()!;
	await screen.locator('.parovanie .kod').waitFor();

	const ctrlCtx = await browser.newContext({ viewport: { width: 1180, height: 820 }, serviceWorkers: 'block' });
	await ctrlCtx.addCookies([{ name: 'ps_session', value: process.env.PS_COOKIE!, url: base }]);
	const ctrl = await ctrlCtx.newPage();
	ctrl.on('pageerror', (e) => errors.push(`ovládač: ${e}`));
	const ctrlLog = trackWs(ctrl, 'ovládač');

	await ctrl.goto(`${base}/premietanie`);
	await ctrl.getByLabel('Kód z obrazovky').fill(kod);
	await ctrl.getByLabel('Meno plátna').fill('Chrám s malým prenosom');
	await ctrl.getByRole('button', { name: 'Pridať plátno' }).click();
	await ctrl.waitForURL(new RegExp(`/premietanie/${kod}$`));
	await ctrl.locator('.mk.zive').waitFor();

	// Load "Omša na skúšku" (9901: Premietaná + Záverečná)
	await ctrl.getByLabel('Program zo spevníka').selectOption({ label: 'Omša na skúšku' });
	await ctrl.locator('.slajdy .slajd').first().waitFor();

	// Open read-only musicians' page (/platno/<hra>/hudobnik)
	const stavNow = await (await fetch(`${base}/platno/${kod}/stav?raz`)).json() as { hra: string };
	const hudCtx = await browser.newContext({ viewport: { width: 1180, height: 820 }, serviceWorkers: 'block' });
	const hud = await hudCtx.newPage();
	hud.on('pageerror', (e) => errors.push(`hudobník: ${e}`));
	const hudLog = trackWs(hud, 'hudobník');

	await hud.goto(`${base}/platno/${stavNow.hra}/hudobnik`);
	await hud.getByRole('heading', { name: 'Premietaná' }).waitFor();
	// the song comes with the page, the connection after it
	await hud.locator('.bez').waitFor({ state: 'detached' });
	// Wait briefly so initial program.json / akordy.json + prog confirmation frames settle on all three pages
	await ctrl.waitForTimeout(400);

	ok(ctrlLog.sockets.length > 0, 'ovládač nepoužil WebSocket');
	ok(screenLog.sockets.length > 0, 'plátno nepoužilo WebSocket');
	ok(hudLog.sockets.length > 0, 'hudobník nepoužil WebSocket');

	const screenWords = () => screen.locator('.platno .slova').last().locator('p').allTextContents().then((l) => l.join(' / '));
	const waitScreen = (want: string, what: string) => screen.waitForFunction((w) => {
		const all = document.querySelectorAll('.platno .slova');
		const last = all[all.length - 1];
		return !!last && [...last.querySelectorAll('p')].map((el) => el.textContent).join(' / ') === w;
	}, want, { timeout: 5000 }).catch(async () => { throw new Error(`${what}: na plátne je „${await screenWords()}“, má byť „${want}“`); });

	const REF = 'Toto je refrén piesne / spievame ho všetci';
	const SL1 = 'Prvá sloha ide takto / a má aj druhý riadok';

	// Helper: run one move, verify all three pages agree, zero HTTP requests, and every WS frame is 1 binary byte
	const checkMove = async (name: string, act: () => Promise<void>, expectScreen: string, expectHudText: string | null) => {
		ctrlLog.reset();
		screenLog.reset();
		hudLog.reset();
		await act();
		await waitScreen(expectScreen, name);
		if (expectHudText !== null) {
			await hud.locator('.r.teraz', { hasText: expectHudText }).first().waitFor({ timeout: 5000 });
		}
		await ctrl.waitForTimeout(100);

		const allHttp = [...ctrlLog.httpReqs, ...screenLog.httpReqs, ...hudLog.httpReqs];
		rovne(allHttp, [], `${name}: HTTP požiadavky pri posune`);

		const sent = ctrlLog.frames.filter((f) => f.dir === 'sent');
		ok(sent.length === 1 && sent[0]!.binary && sent[0]!.bytes <= 1, `${name}: ovládač poslal ${JSON.stringify(sent)}`);

		for (const [label, log] of [['ovládač', ctrlLog], ['plátno', screenLog], ['hudobník', hudLog]] as const) {
			const recv = log.frames.filter((f) => f.dir === 'recv');
			ok(recv.length === 1 && recv[0]!.binary && recv[0]!.bytes <= 1, `${name}: ${label} prijal ${JSON.stringify(recv)}`);
		}
	};

	const tiles = ctrl.locator('.slajdy .slajd');
	const nextBtn = ctrl.getByRole('button', { name: /^Ďalej/ });
	const prevBtn = ctrl.getByRole('button', { name: 'Späť' });

	// 2. Test every kind of move: tap on slide, Ďalej, Späť, hide words, show words, tap on song
	await checkMove('ťuknutie na 1. slohu', () => tiles.nth(1).click(), SL1, 'Prvá sloha ide takto');
	await checkMove('Ďalej na refrén', () => nextBtn.click(), REF, 'Toto je refrén piesne');
	await checkMove('Späť na 1. slohu', () => prevBtn.click(), SL1, 'Prvá sloha ide takto');
	await checkMove('Skryť slová', () => ctrl.getByRole('button', { name: 'Skryť slová' }).click(), '', null);
	await hud.locator('footer').getByText('slová sú skryté').waitFor();
	await checkMove('Ukázať slová', () => ctrl.getByRole('button', { name: 'Ukázať slová' }).click(), SL1, 'Prvá sloha ide takto');
	await checkMove('ťuknutie na 2. pieseň', () => ctrl.locator('.piesne li').nth(1).getByRole('button').first().click(), '', null);
	await hud.getByRole('heading', { name: 'Záverečná' }).waitFor();
	await checkMove('Ďalej na 1. slajd 2. piesne', () => nextBtn.click(), 'Posledná pieseň omše / má jednu slohu', 'Posledná pieseň omše');

	// 3. Offline: several quick presses send only the final place once back online
	await ctrl.locator('.piesne li').first().getByRole('button').first().click();
	await waitScreen('', 'návrat na 1. pieseň');
	await ctrlCtx.setOffline(true);
	await ctrl.locator('.bezsiete').waitFor({ timeout: 5000 });
	// 4 rapid presses: Intro -> 1. sloha -> R -> 2. sloha (step 3)
	for (let i = 0; i < 4; i++) await nextBtn.click();
	await ctrl.locator('.slajdy li:nth-child(4) .slajd[aria-current]').waitFor();
	ok((await screenWords()) === '', 'plátno sa pohlo, hoci ovládač bol bez siete');

	ctrlLog.reset();
	screenLog.reset();
	await ctrlCtx.setOffline(false);
	await waitScreen('Druhá sloha ide inak / aj ona má druhý riadok', 'po návrate siete prišiel posledný slajd');
	await hud.locator('.r.teraz', { hasText: 'Druhá sloha ide inak' }).first().waitFor({ timeout: 5000 });
	await ctrl.waitForTimeout(150);
	const offlineSent = ctrlLog.frames.filter((f) => f.dir === 'sent' && f.binary);
	ok(offlineSent.length === 1 && offlineSent[0]!.bytes === 1, `po návrate z offline odišlo ${JSON.stringify(offlineSent)} namiesto jediného 1-bajtového posunu`);

	// 4. A slow link: each message takes 2 s each way. Nothing connects again, no request goes out, the last press wins.
	const cesta = async (ctx: Awaited<ReturnType<typeof browser.newContext>>, stav: { spojeni: number; ms: number; mrtve: boolean }) => {
		await ctx.routeWebSocket(/\/platno\/.*\/ws/, (page) => {
			const ja = ++stav.spojeni;
			const server = page.connectToServer();
			// a dead link takes everything and brings nothing; only the first one dies
			const posli = (f: () => void) => { if (!(stav.mrtve && ja === 1)) setTimeout(f, stav.ms); };
			page.onMessage((m) => posli(() => server.send(m)));
			server.onMessage((m) => posli(() => page.send(m)));
		});
	};
	const ovladac = async (stav: { spojeni: number; ms: number; mrtve: boolean }, hodiny = false) => {
		const ctx = await browser.newContext({ viewport: { width: 1180, height: 820 }, serviceWorkers: 'block' });
		await ctx.addCookies([{ name: 'ps_session', value: process.env.PS_COOKIE!, url: base }]);
		await cesta(ctx, stav);
		if (hodiny) await ctx.clock.install();
		const page = await ctx.newPage();
		page.on('pageerror', (e) => errors.push(`slabý signál: ${e}`));
		await page.goto(`${base}/premietanie/${kod}`);
		await page.locator('.slajdy .slajd').first().waitFor({ timeout: 10_000 });
		return { ctx, page };
	};
	const pomaly = { spojeni: 0, ms: 0, mrtve: false };
	const slow = await ovladac(pomaly);
	await slow.page.waitForTimeout(400);
	pomaly.ms = 2000;
	const poziadavky: string[] = [];
	slow.page.on('request', (r) => poziadavky.push(`${r.method()} ${new URL(r.url()).pathname}`));
	await slow.page.locator('.slajdy .slajd').nth(1).click();
	await slow.page.locator('.slajdy .slajd').nth(2).click();
	await slow.page.locator('.slajdy .slajd').nth(1).click();
	await waitScreen(SL1, 'posledné stlačenie na pomalej linke');
	await slow.page.waitForTimeout(2500);
	ok((await screenWords()) === SL1, 'po odpovediach na pomalej linke sa plátno pohlo');
	await slow.page.locator('.slajdy li:nth-child(2) .slajd[aria-current]').waitFor({ timeout: 1000 });
	rovne([pomaly.spojeni, poziadavky], [1, []], 'pomalá linka: počet spojení a HTTP požiadavky');
	await slow.ctx.close();

	// 5. The link dies silently under the controller and under the screen: both find out and catch up by themselves
	const mrtvy = { spojeni: 0, ms: 0, mrtve: false }, mrtve2 = { spojeni: 0, ms: 0, mrtve: false };
	const dead = await ovladac(mrtvy, true);
	const deadCtx = await browser.newContext({ viewport: { width: 1280, height: 720 }, serviceWorkers: 'block' });
	await cesta(deadCtx, mrtve2);
	await deadCtx.clock.install();
	const deadScreen = await deadCtx.newPage();
	await deadScreen.goto(`${base}/platno/${kod}`);
	const naMrtvom = (want: string) => deadScreen.waitForFunction((w) => {
		const last = [...document.querySelectorAll('.platno .slova')].at(-1);
		return !!last && [...last.querySelectorAll('p')].map((el) => el.textContent).join(' / ') === w;
	}, want, { timeout: 8000 });
	await naMrtvom(SL1);
	await dead.page.waitForTimeout(400);
	mrtvy.mrtve = mrtve2.mrtve = true;
	await dead.page.locator('.slajdy .slajd').nth(2).click();
	await dead.page.clock.runFor(9000);
	await waitScreen(REF, 'stlačenie na mŕtvom spojení');
	ok((await deadScreen.locator('.platno .slova').last().textContent())?.includes('Prvá sloha'), 'mŕtve spojenie plátna niečo prinieslo');
	await deadScreen.clock.runFor(30_000);
	await deadScreen.clock.runFor(9000);
	await naMrtvom(REF).catch(() => { throw new Error('plátno na mŕtvom spojení nedobehlo posledný slajd'); });
	ok(mrtvy.spojeni >= 2 && mrtve2.spojeni >= 2, `mŕtve spojenie sa neotvorilo znova: ${mrtvy.spojeni}, ${mrtve2.spojeni}`);
	await Promise.all([dead.ctx.close(), deadCtx.close()]);
	// back where the next part starts from
	await tiles.nth(3).click();
	await waitScreen('Druhá sloha ide inak / aj ona má druhý riadok', 'návrat na 2. slohu');

	// 6. WebSocket blocked: all three pages fall back to EventSource + POST and still move together
	const blockWs = async (ctx: Awaited<ReturnType<typeof browser.newContext>>) => {
		await ctx.routeWebSocket(/\/platno\/.*\/ws/, (ws) => ws.close({ code: 1006, reason: 'blocked' }));
	};
	const fbScreenCtx = await browser.newContext({ viewport: { width: 1280, height: 720 }, serviceWorkers: 'block' });
	const fbCtrlCtx = await browser.newContext({ viewport: { width: 1180, height: 820 }, serviceWorkers: 'block' });
	const fbHudCtx = await browser.newContext({ viewport: { width: 1180, height: 820 }, serviceWorkers: 'block' });
	await fbCtrlCtx.addCookies([{ name: 'ps_session', value: process.env.PS_COOKIE!, url: base }]);
	await Promise.all([blockWs(fbScreenCtx), blockWs(fbCtrlCtx), blockWs(fbHudCtx)]);

	const fbScreen = await fbScreenCtx.newPage();
	const fbCtrl = await fbCtrlCtx.newPage();
	const fbHud = await fbHudCtx.newPage();
	fbScreen.on('pageerror', (e) => errors.push(`fallback plátno: ${e}`));
	fbCtrl.on('pageerror', (e) => errors.push(`fallback ovládač: ${e}`));
	fbHud.on('pageerror', (e) => errors.push(`fallback hudobník: ${e}`));

	let postCount = 0;
	fbCtrl.on('request', (r) => { if (r.method() === 'POST' && r.url().includes(`/platno/${kod}/stav`)) postCount++; });

	await Promise.all([
		fbScreen.goto(`${base}/platno/${kod}`),
		fbCtrl.goto(`${base}/premietanie/${kod}`),
		fbHud.goto(`${base}/platno/${stavNow.hra}/hudobnik`)
	]);
	await fbCtrl.locator('.slajdy .slajd').first().waitFor({ timeout: 10_000 });
	await fbHud.getByRole('heading', { name: 'Premietaná' }).waitFor({ timeout: 10_000 });

	// Move from fallback controller -> fallback screen, fallback musician, AND original WS screen all update
	await fbCtrl.getByRole('button', { name: /^Ďalej/ }).click();
	await fbScreen.waitForFunction((w) => {
		const last = [...document.querySelectorAll('.platno .slova')].at(-1);
		return !!last && [...last.querySelectorAll('p')].map((el) => el.textContent).join(' / ') === w;
	}, REF, { timeout: 8000 });
	await fbHud.locator('.r.teraz', { hasText: 'Toto je refrén piesne' }).first().waitFor({ timeout: 8000 });
	await waitScreen(REF, 'pôvodné WS plátno vidí posun z fallback ovládača');
	ok(postCount >= 1, 'fallback ovládač nepoužil POST /stav');

	await Promise.all([fbScreenCtx.close(), fbCtrlCtx.close(), fbHudCtx.close()]);
	rovne(errors, [], 'chyby na stránkach');
} finally {
	await browser.close();
}

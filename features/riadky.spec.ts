// features/riadky.md in a browser. Run through features/run.ts, which gives PS_BASE, PS_COOKIE and PS_OUT.
import path from 'node:path';
import { chromium, type Locator } from 'playwright-core';
import { base, ok, out } from './check.ts';

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? '/usr/bin/chromium' });
try {
	for (const [meno, viewport, hasTouch] of [['pocitac', { width: 1366, height: 768 }, false], ['mobil', { width: 390, height: 844 }, true], ['iphone5s', { width: 320, height: 568 }, true]] as const) {
		const ctx = await browser.newContext({ viewport, hasTouch });
		await ctx.addCookies([{ name: 'ps_session', value: process.env.PS_COOKIE!, url: base }]);
		const p = await ctx.newPage();
		/** Taps the row by its right end, away from the title. */
		const ukraj = async (row: Locator) => {
			await row.scrollIntoViewIfNeeded();
			const b = (await row.boundingBox())!;
			const [x, y] = [b.x + b.width - 8, b.y + b.height - 6];
			await (hasTouch ? p.touchscreen.tap(x, y) : p.mouse.click(x, y));
			return b;
		};
		const kam = (cesta: string) => p.waitForURL((u) => u.pathname === cesta, { timeout: 5000 }).catch(() => ok(false, `${meno}: klepnutie na okraj riadka neotvorilo ${cesta}, ale ${p.url()}`));

		await p.goto(`${base}/manager`);
		await p.waitForLoadState('networkidle');
		ok(!(await p.getByText('Cudzí spevník').count()), `${meno}: v Spevníkoch je spevník, z ktorého tu nie je žiadna pieseň`);
		ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${meno}: Spevníky vytŕčajú do strany`);
		await p.screenshot({ path: path.join(out, `riadky-${meno}.png`), fullPage: true });
		const kniha = p.locator('.books tr', { hasText: 'Omša na skúšku' });
		if (hasTouch) ok(await kniha.locator('.nm').evaluate((e) => e.scrollWidth <= e.clientWidth), `${meno}: názov spevníka je odrezaný`);
		const b = await ukraj(kniha);
		ok(!hasTouch || b.height >= 44, `${meno}: riadok spevníka má len ${b.height} px`);
		await kam('/manager/9901');
		await p.goto(`${base}/manager`);
		await p.waitForLoadState('networkidle');
		await ukraj(p.locator('.programy tr', { hasText: 'Chvály bez signálu' }));
		await kam('/manager/9902');
		await p.waitForLoadState('networkidle');
		await ukraj(p.locator('.hotovy .rd', { hasText: 'Vchádzame s radosťou' }));
		await kam('/lyrics/song/990102');

		await p.goto(`${base}/chords?q=premietan`);
		await p.waitForLoadState('networkidle');
		await ukraj(p.locator('.hit', { hasText: 'Premietaná' }));
		await kam('/chords/song/990020');
		await ctx.close();
	}
} finally {
	await browser.close();
}

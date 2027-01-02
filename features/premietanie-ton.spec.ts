// features/premietanie-ton.md: the key of a song and a quick added song from the controller, while the words are on.
import path from 'node:path';
import { chromium } from 'playwright-core';
import { base, ok, out, rovne } from './check.ts';

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? '/usr/bin/chromium' });
try {
	const errors: string[] = [];
	const nova = async (signed: boolean, height = 700) => {
		const ctx = await browser.newContext({ viewport: { width: 1342, height }, serviceWorkers: 'block' });
		if (signed) await ctx.addCookies([{ name: 'ps_session', value: process.env.PS_COOKIE!, url: base }]);
		const p = await ctx.newPage();
		p.on('pageerror', (e) => errors.push(String(e)));
		return p;
	};
	const screen = await nova(false);
	await screen.goto(`${base}/platno`);
	await screen.waitForURL(/\/platno\/[A-Z2-9]{6}$/);
	const kod = new URL(screen.url()).pathname.split('/').pop()!;
	const c = await nova(true);
	await c.goto(`${base}/premietanie`);
	await c.getByLabel('Kód z obrazovky').fill(kod);
	await c.getByLabel('Meno plátna').fill('Skúška tóniny');
	await c.getByRole('button', { name: 'Pridať plátno' }).click();
	await c.waitForURL(new RegExp(`/premietanie/${kod}$`));
	await c.getByLabel('Program zo spevníka').selectOption({ label: 'Omša na skúšku' });
	await c.locator('.slajdy .slajd').nth(1).click();
	const slova = () => screen.locator('.platno .slova').last().locator('p').allTextContents();
	await screen.getByText('Prvá sloha ide takto').waitFor();

	const { hra } = await (await fetch(`${base}/platno/${kod}/stav?raz`)).json() as { hra: string };
	const hudba = await nova(false), cita = await nova(false);
	await hudba.goto(`${base}/platno/${kod}/hudobnik`);
	await cita.goto(`${base}/platno/${hra}/hudobnik`);
	const ton = (p: typeof c) => p.getByRole('group', { name: 'Tónina' }).locator('b');
	await c.waitForFunction(() => document.querySelector('.ton b')?.textContent === 'Am');
	ok((await cita.getByRole('group', { name: 'Tónina' }).count()) === 0, 'stránka len na čítanie mení tóninu');

	let programov = 0;
	screen.on('request', (r) => { if (r.url().endsWith('/program.json')) programov++; });
	await c.getByRole('button', { name: 'O poltón vyššie' }).click();
	await c.getByRole('button', { name: 'O poltón vyššie' }).click();
	for (const p of [c, hudba]) await p.waitForFunction(() => document.querySelector('.ton b')?.textContent === 'Hm');
	await cita.waitForFunction(() => document.querySelector('.key')?.textContent === 'Hm');
	// every chord moves, also after the number of a stanza and the name of a part
	for (const co of ['Intro: D A Hm G', '1\\. D +A', '®: D +A', 'Medzihra: D A']) await hudba.waitForFunction((x) => new RegExp(x).test(document.querySelector('main')?.textContent ?? ''), co, { timeout: 5000 });
	await hudba.getByRole('button', { name: 'O poltón nižšie' }).click();
	await c.waitForFunction(() => document.querySelector('.ton b')?.textContent === 'Bm');
	rovne([await slova(), programov], [['Prvá sloha ide takto', 'a má aj druhý riadok'], 0], 'plátno po zmene tóniny');

	// a song added from above the slides with the keyboard alone
	await c.getByRole('button', { name: 'Pridať pieseň' }).click();
	const hladat = c.getByLabel('Hľadať, čo pridať');
	ok((await hladat.count()) === 1 && (await hladat.evaluate((e) => e === document.activeElement)), 'nedá sa hneď písať');
	await c.keyboard.type('zaverecna');
	await c.locator('.rychlo .najdene button').first().waitFor();
	await c.screenshot({ path: path.join(out, 'ton-01-pridat.png') });
	await c.keyboard.press('Enter');
	await c.getByText('Pridané hneď za túto pieseň: Záverečná').waitFor();
	rovne(await c.locator('.piesne .t').evaluateAll((l) => l.map((x) => x.firstChild!.textContent)), ['Premietaná', 'Záverečná', 'Záverečná'], 'program po pridaní');
	await c.waitForFunction(() => document.querySelector('.ton b')?.textContent === 'Bm');
	rovne(await slova(), ['Prvá sloha ide takto', 'a má aj druhý riadok'], 'plátno po pridaní piesne');
	await c.keyboard.press('Escape');
	await c.locator('.rychlo').waitFor({ state: 'detached' });
	ok((await c.locator('aside').getByLabel('Hľadať, čo pridať').count()) === 1, 'hľadanie pod programom zmizlo');
	await c.getByRole('button', { name: /^Ďalej/ }).click();
	await screen.getByText('Toto je refrén piesne').waitFor();
	// Ctrl alone hides the words and shows them again, Ctrl+C does nothing to them
	const skryte = async () => (await (await fetch(`${base}/platno/${kod}/stav?raz`)).json() as { blank: boolean }).blank;
	const caka = async (co: boolean, kde: string) => { for (let i = 0; i < 40 && (await skryte()) !== co; i++) await c.waitForTimeout(50); ok((await skryte()) === co, kde); };
	await c.keyboard.press('Control+c');
	await c.waitForTimeout(300);
	await caka(false, 'Ctrl+C skryl slová');
	await c.keyboard.press('Control');
	await caka(true, 'Ctrl neskryl slová');
	await c.getByText('Slová sú skryté').waitFor();
	await c.keyboard.press('Control');
	await caka(false, 'Ctrl neukázal slová');
	await hudba.keyboard.press('Control');
	await hudba.waitForTimeout(300);
	await caka(false, 'Ctrl skryl slová zo stránky, ktorá plátno nevedie');
	await hudba.getByRole('button', { name: 'Vediem plátno' }).click();
	await hudba.keyboard.press('Control');
	await caka(true, 'Ctrl na akordoch neskryl slová');
	await hudba.keyboard.press('Control');
	await caka(false, 'Ctrl na akordoch neukázal slová');
	await c.screenshot({ path: path.join(out, 'ton-02-ovladac.png') });
	await hudba.screenshot({ path: path.join(out, 'ton-03-akordy.png') });
	ok((await ton(hudba).textContent()) === 'Bm', 'tónina na akordoch po Ďalej');

	// a key saved in the songbook reaches everyone who has its chords: on the page that is open, and on one the phone kept
	// from before and opens again
	c.once('dialog', (d) => d.accept()); // the words are on the plátno: load another program?
	await c.getByLabel('Program zo spevníka').selectOption('9901');
	const vidi = (p: typeof c, key: string, co: string) => p.waitForFunction((k) => document.querySelector('.ton b, .key')?.textContent === k, key, { timeout: 5000 })
		.catch(async () => { throw new Error(`${co}: tónina je ${await p.locator('.ton b, .key').first().textContent()}, má byť ${key}`); });
	const stranky = [[c, `${base}/premietanie/${kod}`, 'ovládač'], [hudba, `${base}/platno/${kod}/hudobnik`, 'akordy'], [cita, `${base}/platno/${hra}/hudobnik`, 'akordy len na čítanie']] as const;
	for (const [p, , co] of stranky) await vidi(p, 'Am', co);
	const ulozene = await Promise.all(stranky.map(async ([p, url]) => (await p.context().request.get(url)).text()));
	const ulozenie = await c.evaluate(async () => {
		const body = new FormData();
		body.set('spevnik', '9901');
		body.set('steps', '3');
		return (await fetch('/chords/song/990020?/tonina', { method: 'POST', headers: { 'x-sveltekit-action': 'true' }, body })).json();
	});
	ok(ulozenie.type === 'success', `tónina sa do spevníka neuložila: ${JSON.stringify(ulozenie)}`);
	for (const [p, , co] of stranky) await vidi(p, 'Cm', `${co}, otvorená stránka`);
	for (const [i, [p, url, co]] of stranky.entries()) {
		await p.route(url, (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body: ulozene[i] }), { times: 1 });
		await p.goto(url);
		await vidi(p, 'Cm', `${co}, stránka spred zmeny`);
	}
	rovne(errors, [], 'chyby na stránkach');
} finally {
	await browser.close();
}

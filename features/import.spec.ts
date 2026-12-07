// features/import.md in a browser. Run through features/run.ts, which gives PS_BASE, PS_COOKIE and PS_OUT.
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const base = process.env.PS_BASE!;
const out = process.env.PS_OUT!;
const ok = (cond: unknown, what: string) => {
	if (!cond) throw new Error(what);
};

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? '/usr/bin/chromium' });
try {
	// signed out: the page sends to the sign-in
	const guest = await browser.newPage();
	await guest.goto(`${base}/chords/import`);
	ok(new URL(guest.url()).pathname === '/prihlasenie', `bez prihlásenia skončil na ${guest.url()}`);

	const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
	await ctx.addCookies([{ name: 'ps_session', value: process.env.PS_COOKIE!, url: base }]);
	const p = await ctx.newPage();
	const errors: string[] = [];
	p.on('pageerror', (e) => errors.push(String(e)));
	await p.goto(`${base}/chords`);
	await p.getByRole('link', { name: 'Importovať' }).click();
	await p.waitForURL('**/chords/import');

	const paste = '# Pod Tvojím krídlom\nSpoločenstvo\nCapo 3\nEm         C\nPod Tvojím krídlom skrytý\nG          D\nnebojím sa ničoho\n---\n# Ranná\n[D]Ráno ťa [A]chválim';
	await p.getByRole('textbox', { name: 'Text piesní' }).fill(paste);
	await p.getByRole('checkbox', { name: /Nájsť video/ }).uncheck();
	await p.getByRole('button', { name: 'Importovať' }).click();
	await p.getByText('Hotovo, uložené piesne: 2.').waitFor({ timeout: 30_000 });
	await p.getByText('Uložená na kontrolu: Pod Tvojím krídlom – Spoločenstvo').waitFor();
	await p.getByText('Uložená na kontrolu: Ranná').waitFor();
	await p.screenshot({ path: path.join(out, 'import-text.png'), fullPage: true });

	// the same paste again: nothing saved twice
	await p.getByRole('button', { name: 'Importovať' }).click();
	await p.getByText('Hotovo, uložené piesne: 0.').waitFor({ timeout: 30_000 });
	ok(await p.getByText('Už je v spevníku: Pod Tvojím krídlom').count(), 'druhý import tej istej piesne ju neohlásil ako duplicitu');

	// a text file in the old Windows encoding
	const file = path.join(out, 'piesen-cp1250.txt');
	fs.writeFileSync(file, Buffer.from([...Buffer.from('# '), 0x9a, ...Buffer.from('tvrtok'), 10, ...Buffer.from('C   G'), 10, 0x9e, ...Buffer.from('ivot je dar'), 10]));
	await p.getByRole('tab', { name: 'Súbor' }).click();
	await p.locator('input[type=file]').setInputFiles(file);
	await p.getByRole('button', { name: 'Importovať' }).click();
	await p.getByText('Hotovo, uložené piesne: 1.').waitFor({ timeout: 30_000 });
	await p.getByText('Uložená na kontrolu: štvrtok').waitFor();

	// the saved song: chords over the words, on review
	await p.getByRole('tab', { name: 'Text' }).click();
	await p.goto(`${base}/chords`);
	await p.getByRole('link', { name: /Pod Tvojím krídlom/ }).first().click();
	await p.waitForURL('**/song/**');
	await p.getByText('na kontrolu, vidí ju každý').waitFor();
	const sheet = await p.locator('article.sheet').innerText();
	ok(/Em\s+C\s*\n\s*Pod Tvojím krídlom skrytý/.test(sheet), `akordy nie sú nad textom:\n${sheet.slice(0, 300)}`);
	await p.screenshot({ path: path.join(out, 'import-piesen.png') });
	ok(!errors.length, `chyby na stránke: ${errors.join('; ')}`);
} finally {
	await browser.close();
}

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

	// a recording is far over 512 kB: it has to get as far as the service, which refuses it here
	const sound = path.join(out, 'nahravka.mp3');
	fs.writeFileSync(sound, Buffer.alloc(2 * 2 ** 20, 7));
	await p.locator('input[type=file]').setInputFiles(sound);
	await p.getByRole('button', { name: 'Importovať' }).click();
	await p.getByText('skúšobná služba nahrávky nečíta').waitFor({ timeout: 30_000 });

	// a phone's photo of a songbook page: the song with its chords, author, capo, the performer typed in once
	await p.getByRole('tab', { name: 'Fotka' }).click();
	const page = path.join(out, 'strana.png');
	const png = await p.evaluate(() => {
		const c = document.createElement('canvas');
		[c.width, c.height] = [4032, 3024];
		const g = c.getContext('2d')!;
		g.fillStyle = '#eee';
		g.fillRect(0, 0, 4032, 3024);
		return c.toDataURL('image/png').split(',')[1]!;
	});
	fs.writeFileSync(page, Buffer.from(png, 'base64'));
	await p.getByLabel('Fotky spevníka').setInputFiles(page);
	await p.getByRole('textbox', { name: /Interpret/ }).fill('Zbor na skúšku');
	await p.screenshot({ path: path.join(out, 'import-fotka.png'), fullPage: true });
	await p.getByRole('button', { name: 'Importovať' }).click();
	await p.getByText('Uložená na kontrolu: Ranná z fotky – Zbor na skúšku').waitFor({ timeout: 30_000 });
	await p.getByText('skontroluj slová, ktoré nie sú isté: dom').waitFor();
	await p.screenshot({ path: path.join(out, 'import-fotka-hotovo.png'), fullPage: true });
	await p.setViewportSize({ width: 390, height: 844 });
	ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'záložka Fotka na mobile vytŕča do strany');
	await p.screenshot({ path: path.join(out, 'import-fotka-mobil.png'), fullPage: true });
	await p.setViewportSize({ width: 1366, height: 768 });

	// the sites a link may lead to: every one with its icon, a link and what it gives
	await p.getByRole('tab', { name: 'Odkaz' }).click();
	const sites = p.getByRole('region', { name: 'Odkiaľ vie Partsheet prečítať pieseň' });
	const worship = sites.getByRole('listitem').filter({ has: p.getByRole('link', { name: 'Worship Leader' }) });
	ok((await worship.innerText()).includes('názov, interpret, akordy, refrén, capo, video'), 'pri Worship Leader nie je, čo z piesne prečíta');
	ok(await sites.getByRole('link').count() === 9, 'zoznam stránok nemá deväť odkazov');
	ok(await sites.locator('img').evaluateAll((all) => all.length === 8 && all.every((i) => (i as HTMLImageElement).naturalWidth > 0)), 'niektorá ikona stránky sa nenačítala');
	await p.screenshot({ path: path.join(out, 'import-odkaz.png'), fullPage: true });
	await p.setViewportSize({ width: 390, height: 844 });
	ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'zoznam stránok na mobile vytŕča do strany');
	await p.screenshot({ path: path.join(out, 'import-odkaz-mobil.png'), fullPage: true });
	await p.setViewportSize({ width: 1366, height: 768 });
	// an address of the app without a song says what to copy
	await p.getByRole('textbox', { name: 'Odkazy' }).fill('https://songs.worshipleaderapp.com/#page-list');
	await p.getByRole('button', { name: 'Importovať' }).click();
	await p.getByText('Tento odkaz nevedie na jednu pieseň').waitFor({ timeout: 30_000 });

	// the saved song: chords over the words, on review
	await p.getByRole('tab', { name: 'Text' }).click();
	await p.goto(`${base}/chords`);
	await p.getByRole('link', { name: /Pod Tvojím krídlom/ }).first().click();
	await p.waitForURL('**/song/**');
	await p.getByText('na kontrolu, vidí ju každý').waitFor();
	const sheet = await p.locator('article.sheet').innerText();
	ok(/Em\s+C\s*\n\s*Pod Tvojím krídlom skrytý/.test(sheet), `akordy nie sú nad textom:\n${sheet.slice(0, 300)}`);
	await p.screenshot({ path: path.join(out, 'import-piesen.png') });

	// what a model writes from a songbook photo: the performer, tags, the intro's name; a tag Partsheet lacks is named
	await p.goto(`${base}/chords/import`);
	await p.getByRole('textbox', { name: 'Text piesní' }).fill('# Dlho som blúdil\nInterpret: Kapucíni & Stanley\nAutor: Slavomír Horov\nTagy: overiť s nahrávkou, vymyslený tag\nPredohra: G C D G\n\nG       C\nDlho som blúdil, dlho bol sám');
	await p.getByRole('checkbox', { name: /Nájsť video/ }).uncheck();
	await p.getByRole('button', { name: 'Importovať' }).click();
	await p.getByText('Hotovo, uložené piesne: 1.').waitFor({ timeout: 30_000 });
	await p.getByText('Uložená na kontrolu: Dlho som blúdil – Kapucíni & Stanley').waitFor();
	await p.getByText('tagy, ktoré Partsheet nemá, vynechané: vymyslený tag').waitFor();
	await p.screenshot({ path: path.join(out, 'import-z-fotky.png'), fullPage: true });
	await p.getByRole('link', { name: 'Dlho som blúdil' }).click();
	await p.waitForURL('**/song/**');
	const photo = await p.locator('article.sheet').innerText();
	ok(/Autor: Slavomír Horov/.test(photo) && /Predohra\s*\n\s*G\s+C\s+D\s+G/.test(photo), `chýba autor alebo predohra:\n${photo.slice(0, 300)}`);
	ok((await p.locator('body').innerText()).includes('overiť s nahrávkou'), 'pieseň nemá tag z importu');
	await p.screenshot({ path: path.join(out, 'import-z-fotky-piesen.png') });

	// category Ľudovky + attaching a book source to an existing song while keeping the original first
	await p.goto(`${base}/chords/import`);
	await p.getByRole('textbox', { name: 'Text piesní' }).fill('# A ja taká dzivočka\nKategória: Ľudovky\nC        G\nA ja taká dzivočka cingi lingi bom\n---\n# Pod Tvojím krídlom\nIný interpret\nZdroj: Godzone spevník, s. 12\nF#m        D\nPod Tvojím krídlom skrytý\nA          E\nnebojím sa ničoho');
	await p.getByRole('checkbox', { name: /Nájsť video/ }).uncheck();
	await p.getByRole('button', { name: 'Importovať' }).click();
	await p.getByText('Uložená na kontrolu: A ja taká dzivočka').waitFor({ timeout: 30_000 });
	await p.getByText('Pridaný zdroj (Godzone spevník, s. 12): Pod Tvojím krídlom').waitFor();
	await p.getByRole('link', { name: 'Pod Tvojím krídlom' }).click();
	await p.waitForURL('**/song/**');
	// primary version stays first; ArrowRight on the tablist switches tabs instead of leaving the song
	const songUrl = p.url();
	ok(/Em\s+C\s*\n\s*Pod Tvojím krídlom skrytý/.test(await p.locator('article.sheet').innerText()), 'pôvodná verzia neostala prvá');
	await p.getByRole('tab', { name: 'Naša verzia' }).focus();
	await p.keyboard.press('ArrowRight');
	ok(p.url() === songUrl, `šípka na záložke verzie opustila pieseň (${p.url()})`);
	ok(/F#m\s+D\s*\n\s*Pod Tvojím krídlom skrytý/.test(await p.locator('article.sheet').innerText()), 'prepnutie šípkou na zdroj z knihy neukázalo akordy zo zdroja');
	await p.screenshot({ path: path.join(out, 'import-zdroj.png') });
	// category Ľudovky filter works in library
	await p.goto(`${base}/chords`);
	await p.locator('.cats a', { hasText: 'Ľudovky' }).click();
	await p.waitForURL('**/chords?kategoria=*');
	await p.getByRole('link', { name: /A ja taká dzivočka/ }).waitFor();
	await p.screenshot({ path: path.join(out, 'kategoria-ludovky.png') });
	ok(!errors.length, `chyby na stránke: ${errors.join('; ')}`);
} finally {
	await browser.close();
}

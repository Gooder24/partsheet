// features/kontrola.md in a browser. Run through features/run.ts, which gives PS_BASE, PS_COOKIE and PS_OUT and seeds
// two of tester's songs tagged „overiť s nahrávkou“ (Bude to dobré, Tráva) and one „bez kontroly“ with sure words (Zebra).
import path from 'node:path';
import { chromium } from 'playwright-core';
import { base, ok, out } from './check.ts';

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? '/usr/bin/chromium' });
try {
	const guest = await browser.newPage();
	await guest.goto(`${base}/kontrola`);
	ok(new URL(guest.url()).pathname === '/prihlasenie', `bez prihlásenia skončil na ${guest.url()}`);

	const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
	await ctx.addCookies([{ name: 'ps_session', value: process.env.PS_COOKIE!, url: base }]);
	const p = await ctx.newPage();
	const errors: string[] = [];
	p.on('pageerror', (e) => errors.push(String(e)));

	// /kontrola opens the first song by title, the video on the left, the words on the right
	await p.goto(`${base}/kontrola`);
	await p.waitForURL('**/chords/song/990001/kontrola');
	await p.getByRole('heading', { name: 'Kontrola s videom' }).waitFor();
	await p.getByText('1 / 2').waitFor();
	const src = await p.locator('iframe').getAttribute('src');
	ok(src?.startsWith('https://www.youtube-nocookie.com/embed/jqXM6yYy2T0'), `video nie je vložené: ${src}`);
	const box = async (sel: string) => (await p.locator(sel).first().boundingBox())!;
	ok((await box('iframe')).x < (await box('textarea[name=content]')).x, 'video nie je vľavo od textu');
	await p.screenshot({ path: path.join(out, 'kontrola-vedla-seba.png') });

	// whoever checks it gets the check right away when opening the song; ?text and Zrušiť show the song's own page
	await p.goto(`${base}/chords/song/990002`);
	await p.waitForURL('**/chords/song/990002/kontrola');
	await p.getByRole('link', { name: 'Zrušiť' }).click();
	await p.waitForURL('**/chords/song/990002?text');
	ok(await p.getByRole('link', { name: 'Kontrola s videom' }).count(), 'Zrušiť neukázalo stránku piesne');
	await p.goto(`${base}/chords/song/990001/kontrola`);

	// Uložiť: stays on the song, the fix is kept
	const text = p.locator('textarea[name=content]');
	await text.fill('1. Opravený riadok piesne');
	await p.getByRole('button', { name: /^Uložiť/ }).click();
	// the save re-renders the form: wait until it is back before reading it or pressing keys
	await p.getByRole('button', { name: /^Uložiť/ }).waitFor();
	await p.waitForFunction(() => !document.querySelector('.editor .act button[disabled]'));
	ok((await text.inputValue()).includes('Opravený riadok'), 'Uložiť opravu neuložilo');
	ok(new URL(p.url()).pathname === '/chords/song/990001/kontrola', `Uložiť odišlo z piesne na ${p.url()}`);

	// Overené – ďalšia (Ctrl Enter, anywhere on the page): the tag goes, the next song opens
	await p.keyboard.press('Control+Enter');
	await p.waitForURL('**/chords/song/990002/kontrola');
	await p.getByText('1 / 1').waitFor();
	// the editor is the next song's, not the one just checked (it would overwrite it on save)
	ok(await p.locator('input[name=title]').inputValue() === 'Tráva', `po Overené je v editore názov ${await p.locator('input[name=title]').inputValue()}`);
	ok((await text.inputValue()).includes('Prvý riadok piesne Tráva'), `po Overené je v editore text ${await text.inputValue()}`);
	await p.goto(`${base}/chords/song/990001`);
	ok(!(await p.getByText('overiť s nahrávkou').count()), 'overená pieseň má stále tag „overiť s nahrávkou“');
	ok(await p.getByText('Opravený riadok').count(), 'na stránke piesne nie je opravený text');

	// „Skontrolovaná“ on the song's page: unticked and ticked again, it stays on the page
	const box2 = p.getByRole('checkbox', { name: 'Skontrolovaná' });
	await p.goto(`${base}/chords/song/990020`);
	ok(await box2.isChecked(), 'skontrolovaná pieseň nemá zaškrtnuté „Skontrolovaná“');
	await box2.click();
	await p.getByText('bez kontroly, vidí ju každý').waitFor();
	ok(await box2.isEnabled(), 'po odškrtnutí ostalo políčko vypnuté');
	await p.goto(`${base}/chords?q=premietan`);
	await p.locator('.hit', { hasText: 'Premietaná' }).getByText('bez kontroly').waitFor();
	await p.goto(`${base}/chords/song/990020`);
	await box2.click();
	await p.waitForFunction(() => !document.querySelector('.mk.bez'));
	await p.reload();
	ok(await box2.isChecked(), 'zaškrtnutie sa neuložilo');

	// the song page offers the check for a song with a video
	await p.goto(`${base}/chords/song/990001`);
	await p.getByRole('link', { name: 'Kontrola s videom' }).click();
	await p.waitForURL('**/chords/song/990001/kontrola');
	ok(!(await p.getByRole('button', { name: /Overené/ }).count()), 'overená pieseň ponúka znova Overené');

	// the last one checked: nothing is left
	await p.goto(`${base}/chords/song/990002/kontrola`);
	await p.getByRole('button', { name: /Overené/ }).click();
	await p.waitForURL('**/kontrola');
	await p.getByText('Ostatné piesne „bez kontroly“ s videom: 1.').waitFor();
	await p.screenshot({ path: path.join(out, 'kontrola-ostatne.png') });

	// a song the import was sure of opens as it is, with the mark, the original and the chords to look at
	await p.goto(`${base}/chords/song/990003`);
	ok(new URL(p.url()).pathname === '/chords/song/990003', `istá pieseň otvorila ${p.url()}`);
	await p.getByText('bez kontroly, vidí ju každý').waitFor();
	await p.getByText('Originál: Kôň – Iný spevák').waitFor();
	ok(await p.getByRole('link', { name: 'Pozrieť originál' }).getAttribute('href') === 'https://supermusic.cz/kon', 'odkaz na originál nevedie na jeho akordy');
	await p.getByText('Akordy dal import z originálu, miest na kontrolu: 1').click();
	await p.getByText('2. riadok: C alebo Am').waitFor();
	await p.screenshot({ path: path.join(out, 'kontrola-bez-kontroly.png'), fullPage: true });
	// a visitor sees the same mark and no tick
	await guest.goto(`${base}/chords/song/990003`);
	await guest.getByText('bez kontroly').first().waitFor();
	ok(!(await guest.getByRole('checkbox', { name: 'Skontrolovaná' }).count()), 'návštevník vidí „Skontrolovaná“');

	// /kontrola goes on with those too; after the last nothing is left
	await p.goto(`${base}/kontrola`);
	await p.getByRole('link', { name: 'Kontrolovať aj tie' }).click();
	await p.waitForURL('**/chords/song/990003/kontrola');
	await p.getByRole('button', { name: /Overené/ }).click();
	await p.waitForURL('**/kontrola');
	await p.getByText('Nič nečaká na kontrolu').waitFor();
	await p.screenshot({ path: path.join(out, 'kontrola-hotovo.png') });
	ok(!errors.length, `chyby na stránke: ${errors.join('; ')}`);
} finally {
	await browser.close();
}

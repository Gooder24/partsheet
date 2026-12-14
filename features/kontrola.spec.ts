// features/kontrola.md in a browser. Run through features/run.ts, which gives PS_BASE, PS_COOKIE and PS_OUT and seeds
// two of tester's public songs „bez kontroly“ (Bude to dobré, Tráva).
import path from 'node:path';
import { chromium } from 'playwright-core';

const base = process.env.PS_BASE!;
const out = process.env.PS_OUT!;
const ok = (cond: unknown, what: string) => {
	if (!cond) throw new Error(what);
};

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

	// a song „bez kontroly“ whose words were sure is not on the check: it opens as it is
	await p.goto(`${base}/chords/song/990003`);
	ok(new URL(p.url()).pathname === '/chords/song/990003', `istá pieseň otvorila ${p.url()}`);
	await p.getByText('bez kontroly').first().waitFor();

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
	ok(!(await p.getByText('bez kontroly').count()), 'overená pieseň je stále „bez kontroly“');
	ok(await p.getByText('Opravený riadok').count(), 'na stránke piesne nie je opravený text');

	// „Skontrolovaná“ on the song's page: unticked and ticked again, it stays on the page (?text), not on the check
	const checkedBox = p.getByRole('checkbox', { name: 'Skontrolovaná' });
	await checkedBox.click();
	await p.waitForURL((u) => u.pathname === '/chords/song/990001' && u.searchParams.has('text'));
	await p.getByText('bez kontroly').first().waitFor();
	ok(await checkedBox.isEnabled(), 'po odškrtnutí ostalo políčko vypnuté');
	await checkedBox.click();
	await p.waitForFunction(() => !document.querySelector('form.checked input[disabled]'));
	ok(!(await p.getByText('bez kontroly').count()), 'zaškrtnutá pieseň je stále „bez kontroly“');
	ok(new URL(p.url()).pathname === '/chords/song/990001' && new URL(p.url()).searchParams.has('text'), `zaškrtnutie odišlo na ${p.url()}`);
	await p.reload();
	ok(await checkedBox.isChecked(), 'zaškrtnutie sa neuložilo');
	await p.goto(`${base}/chords/song/990001`);
	ok(new URL(p.url()).pathname === '/chords/song/990001', `skontrolovaná pieseň otvorila ${p.url()}`);

	// the song page offers the check for a song with a video
	await p.getByRole('link', { name: 'Kontrola s videom' }).click();
	await p.waitForURL('**/chords/song/990001/kontrola');
	ok(!(await p.getByRole('button', { name: /Overené/ }).count()), 'overená pieseň ponúka znova Overené');

	// the last one checked: nothing is left
	await p.goto(`${base}/chords/song/990002/kontrola`);
	await p.getByRole('button', { name: /Overené/ }).click();
	await p.waitForURL('**/kontrola');
	await p.getByText('Nič nečaká na kontrolu').waitFor();
	await p.screenshot({ path: path.join(out, 'kontrola-hotovo.png') });
	ok(!errors.length, `chyby na stránke: ${errors.join('; ')}`);
} finally {
	await browser.close();
}

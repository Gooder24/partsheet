// features/premietanie.md in two browsers at once: the screen by the projector (no account) and the controller
// (tester). Run through features/run.ts, which gives PS_BASE, PS_COOKIE and PS_OUT and seeds the songbook „Omša na
// skúšku“ (9901) with „Premietaná“ (990020: intro, two verses, a refrain sung three times, an interlude, a bridge)
// and „Záverečná“ (990021).
import path from 'node:path';
import zlib from 'node:zlib';
import { chromium, type Page } from 'playwright-core';

const base = process.env.PS_BASE!;
const out = process.env.PS_OUT!;
const ok = (cond: unknown, what: string) => {
	if (!cond) throw new Error(what);
};
const shot = (p: Page, name: string) => p.screenshot({ path: path.join(out, `premietanie-${name}.png`) });

// a picture of one colour, with bytes after its end so it is larger than one piece of an upload
function png(w: number, h: number, rgb: [number, number, number], size: number) {
	const chunk = (type: string, data: Buffer) => {
		const body = Buffer.concat([Buffer.from(type), data]);
		const len = Buffer.alloc(4);
		len.writeUInt32BE(data.length);
		const crc = Buffer.alloc(4);
		crc.writeUInt32BE(zlib.crc32(body));
		return Buffer.concat([len, body, crc]);
	};
	const head = Buffer.alloc(13);
	head.writeUInt32BE(w, 0);
	head.writeUInt32BE(h, 4);
	head[8] = 8;
	head[9] = 2;
	const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: w }, () => rgb).flat())]);
	const made = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head),
		chunk('IDAT', zlib.deflateSync(Buffer.concat(Array.from({ length: h }, () => row)))), chunk('IEND', Buffer.alloc(0))]);
	return Buffer.concat([made, Buffer.alloc(size - made.length)]);
}

// a camera that is not there: Chromium's own test picture, allowed without a question
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? '/usr/bin/chromium', args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
try {
	const errors: string[] = [];
	// the screen: a computer by the projector, nobody signed in
	const box = await browser.newContext({ viewport: { width: 1280, height: 720 } });
	const screen = await box.newPage();
	screen.on('pageerror', (e) => errors.push(`plátno: ${e}`));
	// the words the screen shows now, lines joined by " / "; an empty string is the background alone
	const words = () => screen.locator('.platno .slova').last().locator('p').allTextContents().then((l) => l.join(' / '));
	const shows = async (want: string, what: string) => {
		const t0 = Date.now();
		await screen.waitForFunction((w) => {
			// the slide that leaves fades for a moment beside the one that came: the last is the one that came
			const all = document.querySelectorAll('.platno .slova');
			const last = all[all.length - 1];
			return !!last && [...last.querySelectorAll('p')].map((p) => p.textContent).join(' / ') === w;
		}, want, { timeout: 5000 }).catch(async () => { throw new Error(`${what}: na plátne je „${await words()}“, má byť „${want}“`); });
		return Date.now() - t0;
	};

	await screen.goto(`${base}/platno`);
	await screen.waitForURL(/\/platno\/[A-Z2-9]{6}$/);
	const kod = new URL(screen.url()).pathname.split('/').pop()!;
	await screen.locator('.parovanie .kod').waitFor();
	ok((await screen.locator('.parovanie .kod').textContent()) === kod, 'plátno neukazuje svoj kód');
	await shot(screen, '01-platno-kod');

	// the controller: tester on a tablet
	const tablet = await browser.newContext({ viewport: { width: 1180, height: 820 } });
	await tablet.addCookies([{ name: 'ps_session', value: process.env.PS_COOKIE!, url: base }]);
	const p = await tablet.newPage();
	p.on('pageerror', (e) => errors.push(`ovládač: ${e}`));
	await p.goto(`${base}/premietanie`);
	await p.getByLabel('Kód z obrazovky').fill(kod.toLowerCase());
	await p.getByLabel('Meno plátna').fill('Kostol');
	await shot(p, '02-pridat-platno');
	await p.getByRole('button', { name: 'Pridať plátno' }).click();
	await p.waitForURL(new RegExp(`/premietanie/${kod}$`));
	await screen.locator('.pripravene').waitFor();
	// the controller is live once it says the screen is on
	await p.locator('.mk.zive').waitFor();

	// the program from a songbook
	await p.getByLabel('Program zo spevníka').selectOption({ label: 'Omša na skúšku' });
	await p.locator('.piesne li').nth(1).waitFor();
	ok((await p.locator('.piesne li').count()) === 2, 'program nemá dve piesne');
	const tiles = p.locator('.slajdy .slajd');
	await tiles.first().waitFor();
	const labels = (await tiles.locator('.lab b').allTextContents()).join(' ');
	ok(labels === 'Intro 1 R 2 R Medzihra B R', `dlaždice sú „${labels}“`);
	ok((await words()) === '', 'pred prvým ťuknutím sú na plátne slová');
	await shot(p, '03-program');

	// a tap on a tile is on the screen within a second
	await tiles.nth(1).click();
	const took = await shows('Prvá sloha ide takto / a má aj druhý riadok', 'ťuknutie na 1. slohu');
	ok(took < 1000, `text bol na plátne až po ${took} ms`);
	await p.locator('.slajd[aria-current]').getByText('na plátne').waitFor();
	await shot(p, '04-ovladac-sloha');
	await shot(screen, '05-platno-sloha');

	// Ďalej walks the order as it is sung: the refrain again after the second verse, the interlude without words
	const next = p.getByRole('button', { name: /^Ďalej/ });
	const REF = 'Toto je refrén piesne / spievame ho všetci';
	await next.click();
	await shows(REF, 'refrén po 1. slohe');
	await next.click();
	await shows('Druhá sloha ide inak / aj ona má druhý riadok', '2. sloha');
	await next.click();
	await shows(REF, 'refrén po 2. slohe');
	ok((await p.locator('.slajd[aria-current] .lab b').textContent()) === 'R' && (await tiles.nth(4).getAttribute('aria-current')) === 'true', 'druhý refrén nie je piata dlaždica');
	await next.click();
	await shows('', 'medzihra');
	await p.locator('.kde').getByText('Medzihra: hrá sa bez slov').waitFor();
	ok((await p.locator('.slajd[aria-current] .riadky').textContent())?.includes('bez slov'), 'dlaždica medzihry nehovorí bez slov');
	await shot(p, '06-ovladac-medzihra');
	await shot(screen, '07-platno-medzihra');

	// the stage view on another output of the same screen shows the interlude and what comes
	const stage = await box.newPage();
	await stage.goto(`${base}/platno/${kod}?ako=kapela`);
	await stage.locator('.kapela-list .sekcia').getByText('Medzihra').waitFor();
	ok((await stage.locator('.kapela-list footer').textContent())?.includes('Toto je bridge'), 'pohľad pre kapelu neukazuje, čo ide ďalej');
	await shot(stage, '08-pre-kapelu');
	await stage.close();
	// the layout is this output's own: back to the whole screen for the rest
	await screen.keyboard.press('1');

	// the clicker on the box, with the box cut off from the server: the slide moves, the controller catches up after
	await box.setOffline(true);
	await screen.keyboard.press('ArrowRight');
	await shows('Toto je bridge / len raz za pieseň', 'klikátko bez siete');
	await screen.keyboard.press('PageDown');
	await shows(REF, 'klikátko bez siete, druhý raz');
	ok((await p.locator('.slajd[aria-current] .lab b').textContent()) === 'Medzihra', 'ovládač sa pohol, hoci plátno bolo bez siete');
	await box.setOffline(false);
	await p.locator('.slajdy li:nth-child(8) .slajd[aria-current]').waitFor({ timeout: 15000 });
	await shot(p, '09-ovladac-po-navrate');

	// hide and show the words
	await p.getByRole('button', { name: 'Skryť slová' }).click();
	await shows('', 'skryté slová');
	await p.getByRole('button', { name: 'Ukázať slová' }).click();
	await shows(REF, 'ukázané slová');

	// a background from the tablet: a picture sent in pieces, under the words on the screen
	await p.getByRole('button', { name: 'Vzhľad a obrazovky' }).click();
	const picture = png(64, 36, [20, 60, 120], 900_000);
	await p.getByLabel('Obrázok alebo video z tohto zariadenia').setInputFiles({ name: 'Pozadie kostol.PNG', mimeType: 'image/png', buffer: picture });
	await screen.waitForFunction(() => {
		const i = document.querySelector('img.pozadie');
		return i instanceof HTMLImageElement && i.complete && i.naturalWidth === 64;
	}, null, { timeout: 15000 });
	const src = (await screen.locator('img.pozadie').getAttribute('src'))!;
	ok(new RegExp(`^/platno/${kod}/pozadie/${kod}-[0-9a-f]{8}\\.png$`).test(src), `pozadie má adresu ${src}`);
	const whole = await fetch(base + src);
	ok(whole.status === 200 && Buffer.from(await whole.arrayBuffer()).equals(picture), 'nahraté pozadie nie je ten istý súbor');
	const part = await fetch(base + src, { headers: { range: 'bytes=100-199' } });
	ok(part.status === 206 && part.headers.get('content-range') === `bytes 100-199/${picture.length}` && (await part.arrayBuffer()).byteLength === 100, 'pozadie sa nedá čítať po častiach');
	ok((await words()) === REF, 'slová pod pozadím zmizli');
	await shot(screen, '09b-platno-pozadie');
	// the live camera of the box by the projector
	await p.locator('#vzhlad').getByRole('button', { name: 'Kamera' }).click();
	await screen.waitForFunction(() => {
		const v = document.querySelector('video.pozadie');
		return v instanceof HTMLVideoElement && v.videoWidth > 0 && !v.paused;
	}, null, { timeout: 15000 });
	await screen.keyboard.press('2');
	await shot(screen, '09c-platno-kamera-pas');
	await screen.keyboard.press('1');
	await shot(p, '09d-vzhlad');
	await p.locator('#vzhlad').getByRole('button', { name: 'Čierna' }).click();
	await screen.locator('.pozadie').waitFor({ state: 'detached' });
	await p.getByRole('button', { name: 'Vzhľad a obrazovky' }).click();

	// the slides of the song, changed by hand: the program follows
	await p.getByRole('link', { name: 'Upraviť slajdy' }).click();
	await p.waitForURL(/\/lyrics\/song\/990020\/slajdy/);
	const zapis = p.getByLabel('Zápis');
	ok((await zapis.inputValue()).includes('Poradie: Intro 1 R 2 R Medzihra B R'), 'návrh nemá poradie s opakovaným refrénom');
	await zapis.fill('Poradie: 1 Medzihra 1 R×2\n\n[1]\nNová prvá sloha\nručne napísaná\n\n[Medzihra] 8 taktov organ\n\n[R]\nNový refrén');
	await p.locator('.nahlad li').nth(4).waitFor();
	await shot(p, '10-slajdy');
	await p.getByRole('button', { name: /^Uložiť slajdy/ }).click();
	await p.waitForURL(new RegExp(`/premietanie/${kod}$`));
	await tiles.nth(4).waitFor();
	const after = (await tiles.locator('.lab b').allTextContents()).join(' ');
	ok(after === '1 Medzihra 1 R R', `po úprave sú dlaždice „${after}“`);
	ok((await tiles.nth(1).locator('.riadky').textContent())?.includes('8 taktov organ'), 'poznámka medzihry nie je na dlaždici');
	await tiles.nth(0).click();
	await shows('Nová prvá sloha / ručne napísaná', 'plátno po úprave slajdov');
	await shot(screen, '11-platno-po-uprave');

	// the next song, and the screen keeps its code over a restart of the browser page
	await p.locator('.piesne li').nth(1).getByRole('button').first().click();
	await shows('', 'pripravená ďalšia pieseň');
	await next.click();
	await shows('Posledná pieseň omše / má jednu slohu', 'prvý slajd druhej piesne');
	await screen.goto(`${base}/platno`);
	await screen.waitForURL(new RegExp(`/platno/${kod}$`));
	await shows('Posledná pieseň omše / má jednu slohu', 'plátno po znovuotvorení');

	// the screen is among tester's screens, with its program
	await p.goto(`${base}/premietanie`);
	await p.getByRole('link', { name: /Kostol/ }).waitFor();
	await shot(p, '12-tvoje-platna');

	// the same controller on a phone: Ďalej is in reach without scrolling, and moves the screen
	const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
	await phone.addCookies([{ name: 'ps_session', value: process.env.PS_COOKIE!, url: base }]);
	const m = await phone.newPage();
	m.on('pageerror', (e) => errors.push(`mobil: ${e}`));
	await m.goto(`${base}/premietanie/${kod}`);
	const mNext = m.getByRole('button', { name: /^Ďalej/ });
	await mNext.waitFor();
	const at = await mNext.boundingBox();
	ok(at && at.y >= 0 && at.y + at.height <= 844 && at.height >= 56, `Ďalej na mobile je na ${JSON.stringify(at)}`);
	ok(await m.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'ovládač na mobile sa posúva do strany');
	await m.locator('.piesne li').first().getByRole('button').first().tap();
	await shows('', 'mobil: pripravená prvá pieseň');
	await mNext.tap();
	await shows('Nová prvá sloha / ručne napísaná', 'Ďalej z mobilu');
	await m.locator('.slajd[aria-current]').waitFor();
	await shot(m, '13-mobil');
	ok(!errors.length, `chyby na stránke: ${errors.join('; ')}`);
} finally {
	await browser.close();
}

// features/premietanie.md in two browsers at once: the screen by the projector (no account) and the controller
// (tester). Run through features/run.ts, which gives PS_BASE, PS_COOKIE and PS_OUT and seeds the songbook „Omša na
// skúšku“ (9901) with „Premietaná“ (990020: intro, two verses, a refrain sung three times, an interlude, a bridge)
// and „Záverečná“ (990021).
import path from 'node:path';
import zlib from 'node:zlib';
import { chromium, type Page, type Route } from 'playwright-core';
import { base, ok, out } from './check.ts';

// a picture shows where a change of colour ends, not the middle of it
const shot = (p: Page, name: string) => p.screenshot({ path: path.join(out, `premietanie-${name}.png`), animations: 'disabled' });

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
	// a picture of the screen waits until the words that came are whole and the ones that left are gone
	const screenShot = async (name: string) => {
		await screen.waitForFunction(() => {
			const all = [...document.querySelectorAll('.platno .slova')];
			return all.length <= 1 && all.every((el) => getComputedStyle(el).opacity === '1');
		});
		await shot(screen, name);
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
	await screenShot('05-platno-sloha');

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
	await screenShot('07-platno-medzihra');

	// the stage view on another output of the same screen shows the interlude and what comes
	const stage = await box.newPage();
	await stage.goto(`${base}/platno/${kod}?ako=kapela`);
	await stage.locator('.kapela-list .sekcia').getByText('Medzihra').waitFor();
	ok((await stage.locator('.kapela-list footer').textContent())?.includes('Toto je bridge'), 'pohľad pre kapelu neukazuje, čo ide ďalej');
	await shot(stage, '08-pre-kapelu');
	await stage.close();

	// the words for a production: the address from the controller in another computer (vMix, OBS), only the words on a
	// transparent page, moving with Ďalej
	await p.getByRole('button', { name: 'Vzhľad a obrazovky' }).click();
	const adresa = await p.getByLabel('Adresa výstupu do produkcie').inputValue();
	ok(adresa === `${base}/platno/${kod}/vystup`, `adresa výstupu je ${adresa}`);
	await p.getByRole('group', { name: 'Pozadie výstupu' }).getByRole('button', { name: 'Čierne' }).click();
	ok((await p.getByLabel('Adresa výstupu do produkcie').inputValue()) === `${adresa}?pozadie=cierna`, 'čierne pozadie nie je v adrese výstupu');
	await p.getByRole('group', { name: 'Pozadie výstupu' }).getByRole('button', { name: 'Priehľadné' }).click();
	// the preview is the output itself, loaded again with the address
	await p.frameLocator('.nahlad iframe').locator('.vystup.priehladne').waitFor();
	await shot(p, '08b-do-produkcie');
	await p.getByRole('button', { name: 'Vzhľad a obrazovky' }).click();
	const mix = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage();
	mix.on('pageerror', (e) => errors.push(`výstup: ${e}`));
	await mix.goto(adresa);
	const mixWords = () => mix.locator('.vystup .slova').last().locator('p').allTextContents().then((l) => l.join(' / '));
	await mix.locator('.vystup').waitFor();
	const bgs = await mix.evaluate(() => ['html', 'body', '.ps', '.vystup'].map((s) => getComputedStyle(document.querySelector(s)!).backgroundColor));
	ok(bgs.every((c) => c === 'rgba(0, 0, 0, 0)'), `výstup nie je priehľadný: ${bgs.join(', ')}`);
	ok(!(await mix.locator('.parovanie, .kod').count()), 'výstup ukazuje niečo okrem slov');
	await next.click();
	await shows('Toto je bridge / len raz za pieseň', 'bridge na plátne');
	await mix.waitForFunction(() => [...(document.querySelectorAll('.vystup .slova') ?? [])].at(-1)?.textContent === 'Toto je bridgelen raz za pieseň', null, { timeout: 5000 })
		.catch(async () => { throw new Error(`výstup ukazuje „${await mixWords()}“, plátno bridge`); });
	ok((await mixWords()) === (await words()), 'výstup a plátno ukazujú iné slová');
	await mix.waitForFunction(() => [...document.querySelectorAll('.vystup .slova')].every((el, i, all) => all.length === 1 && getComputedStyle(el).opacity === '1'));
	await mix.screenshot({ path: path.join(out, 'premietanie-08c-vystup-priehladny.png'), omitBackground: true });
	const bridgeBottom = await mix.locator('.vystup .slova p').last().evaluate((el) => el.getBoundingClientRect().bottom);
	ok(bridgeBottom > 1080 * 0.85, `slová výstupu nie sú v páse dole (spodok ${bridgeBottom})`);
	await p.getByRole('button', { name: 'Späť' }).click();
	await shows('', 'späť na medzihru');
	// for a switcher: black behind the words, and in the middle of the whole picture, already in the first picture
	await mix.goto(`${adresa}?pozadie=cierna&ako=plne`, { waitUntil: 'commit' });
	await mix.locator('.vystup').waitFor();
	ok((await mix.evaluate(() => getComputedStyle(document.querySelector('.vystup')!).backgroundColor)) === 'rgb(0, 0, 0)', 'výstup s pozadie=cierna nie je čierny');
	await mix.context().close();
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

	// Ďalej alone, from the start of the song to its end: every step of the order in turn, the refrain three times
	await p.locator('.piesne li').first().getByRole('button').first().click();
	await p.locator('.kde').getByText('Pieseň je pripravená').waitFor();
	await shows('', 'pripravená prvá pieseň');
	const order = ['', 'Prvá sloha ide takto / a má aj druhý riadok', REF, 'Druhá sloha ide inak / aj ona má druhý riadok', REF, '', 'Toto je bridge / len raz za pieseň', REF];
	for (const [i, want] of order.entries()) {
		await next.click();
		await p.locator(`.slajdy li:nth-child(${i + 1}) .slajd[aria-current]`).waitFor();
		await shows(want, `Ďalej, ${i + 1}. krok poradia`);
	}
	// after the last slide Ďalej makes the next song ready, without words; Späť returns to the last refrain
	ok((await next.textContent())?.includes('pieseň Záverečná'), 'Ďalej na konci piesne nehovorí, že ide ďalšia pieseň');
	await next.click();
	await p.getByRole('heading', { name: 'Záverečná' }).waitFor();
	await p.locator('.kde').getByText('Pieseň je pripravená').waitFor();
	await shows('', 'pripravená ďalšia pieseň po konci prvej');
	await p.getByRole('button', { name: 'Späť' }).click();
	await p.locator('.slajdy li:nth-child(8) .slajd[aria-current]').waitFor();
	await shows(REF, 'Späť z ďalšej piesne');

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
	await screenShot('09b-platno-pozadie');
	// the live camera of the box by the projector
	await p.locator('#vzhlad').getByRole('button', { name: 'Kamera' }).click();
	await screen.waitForFunction(() => {
		const v = document.querySelector('video.pozadie');
		return v instanceof HTMLVideoElement && v.videoWidth > 0 && !v.paused;
	}, null, { timeout: 15000 });
	await screen.keyboard.press('2');
	await screenShot('09c-platno-kamera-pas');
	await screen.keyboard.press('1');
	await p.locator('.hore').evaluate((el) => el.scrollIntoView({ block: 'start' }));
	await shot(p, '09d-vzhlad');
	await p.locator('#vzhlad').getByRole('button', { name: 'Čierna' }).click();
	await screen.locator('.pozadie').waitFor({ state: 'detached' });
	await p.getByRole('button', { name: 'Vzhľad a obrazovky' }).click();

	// Slajdy on the song's own page opens the same editor; a zápis it refuses says why until the text changes
	const s = await tablet.newPage();
	s.on('pageerror', (e) => errors.push(`pieseň: ${e}`));
	s.on('dialog', (d) => void d.accept());
	await s.goto(`${base}/lyrics/song/990020`);
	await s.getByRole('link', { name: 'Slajdy', exact: true }).click();
	await s.waitForURL(/\/lyrics\/song\/990020\/slajdy$/);
	const draft = await s.getByLabel('Zápis').inputValue();
	ok(draft.includes('Poradie: Intro 1 R 2 R Medzihra B R'), 'Slajdy z piesne neukazujú návrh');
	await s.getByLabel('Zápis').fill('');
	await s.getByRole('button', { name: /^Uložiť slajdy/ }).click();
	await s.getByText('Zápis je prázdny').waitFor();
	await s.getByLabel('Zápis').fill('[1]\nSlovo');
	await s.getByText('Zápis je prázdny').waitFor({ state: 'detached' });
	await s.getByRole('link', { name: 'Zrušiť' }).click();
	await s.waitForURL(/\/lyrics\/song\/990020$/);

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
	await screenShot('11-platno-po-uprave');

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
	// on a phone the tiles do not fit above the bar: the one on the screen is scrolled to where it is seen whole,
	// under the header and above the bar with Ďalej
	const seen = (n: number) => m.waitForFunction((i) => {
		const tile = document.querySelector(`.slajdy li:nth-child(${i}) .slajd[aria-current]`)?.getBoundingClientRect();
		const bar = document.querySelector('.lista')?.getBoundingClientRect();
		const head = document.querySelector('header.bar')?.getBoundingClientRect();
		return !!tile && !!bar && !!head && tile.top >= Math.max(0, head.bottom) && tile.bottom <= bar.top;
	}, n, { timeout: 5000 }).catch(() => { throw new Error(`mobil: ${n}. dlaždicu na plátne nie je celú vidieť`); });
	const sung = ['Nová prvá sloha / ručne napísaná', '', 'Nová prvá sloha / ručne napísaná', 'Nový refrén', 'Nový refrén'];
	for (const [i, want] of sung.entries()) {
		await mNext.tap();
		await seen(i + 1);
		await shows(want, `Ďalej z mobilu, ${i + 1}. krok`);
		if (i === 1) await shot(m, '13-mobil');
	}

	// Vrátiť návrh puts the draft back, in the editor it is pressed in and in the program
	await s.goto(`${base}/lyrics/song/990020/slajdy`);
	ok((await s.getByLabel('Zápis').inputValue()).includes('Nová prvá sloha'), 'Slajdy neukazujú uložený zápis');
	// what was typed and not saved goes too, as the question said
	const backToDraft = async (what: string) => {
		await s.getByLabel('Zápis').fill('[1]\nRozpísané a neuložené');
		await s.getByRole('button', { name: 'Vrátiť návrh' }).click();
		await s.getByText('Toto je návrh z textu piesne').waitFor();
		await s.waitForFunction((d) => document.querySelector<HTMLTextAreaElement>('textarea[name=text]')?.value === d && !document.querySelector('.act .mk'), draft, { timeout: 5000 })
			.catch(async () => { throw new Error(`${what}: v zápise ostalo „${await s.getByLabel('Zápis').inputValue()}“`); });
		ok(!(await s.getByRole('button', { name: 'Vrátiť návrh' }).count()), `${what}: tlačidlo Vrátiť návrh ostalo`);
	};
	// a controller loaded before the slides were changed: the old ones cannot be pressed, the new ones can once they are here
	const ovladac = `${base}/premietanie/${kod}`, spred = await (await tablet.request.get(ovladac)).text();
	const kde = async () => JSON.stringify(((await (await fetch(`${base}/platno/${kod}/stav?raz`)).json()) as { pos: unknown }).pos);
	await backToDraft('Vrátiť návrh po ručnom zápise');
	const old = await browser.newContext({ serviceWorkers: 'block' }); // keeps nothing of its own, unlike the open ones
	await old.addCookies([{ name: 'ps_session', value: process.env.PS_COOKIE!, url: base }]);
	const o = await old.newPage();
	let pusti = () => {};
	const program = new Promise<void>((done) => (pusti = done));
	await o.route('**/program.json', async (r) => { await program; await r.continue(); }, { times: 1 });
	await o.route(ovladac, (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body: spred }), { times: 1 });
	const stalo = await kde(), pyta = o.waitForRequest('**/program.json');
	await o.goto(ovladac);
	await pyta;
	ok((await o.locator('.slajdy').textContent())?.includes('Nová prvá sloha'), 'ovládač spred zmeny neukazuje staré slajdy');
	await o.keyboard.press(' ');
	await o.locator('.slajdy .slajd').nth(3).click({ timeout: 500 }).catch(() => {});
	await o.waitForTimeout(300);
	ok((await kde()) === stalo, `staré slajdy pohli plátno z ${stalo} na ${await kde()}`);
	pusti();
	await o.waitForFunction(() => { const s = document.querySelector<HTMLElement>('.slajdy'); return s && !s.inert && !s.textContent!.includes('Nová prvá sloha'); });
	await old.close();
	// the same when the zápis that was saved is the draft itself
	await s.getByRole('button', { name: /^Uložiť slajdy/ }).click();
	await s.waitForURL(/\/lyrics\/song\/990020$/);
	await s.goto(`${base}/lyrics/song/990020/slajdy`);
	await s.getByText('Naposledy ich upravil').waitFor();
	await backToDraft('Vrátiť návrh, keď bol uložený návrh');
	await m.locator('.slajdy li:nth-child(8)').waitFor();
	ok((await m.locator('.slajdy .slajd .lab b').allTextContents()).join(' ') === 'Intro 1 R 2 R Medzihra B R', 'program po Vrátiť návrh nejde podľa návrhu');
	await s.close();

	// the code typed in small letters is the same screen; letting it go gives the screen a new code
	await p.goto(`${base}/premietanie/${kod.toLowerCase()}`);
	await p.waitForURL(new RegExp(`/premietanie/${kod}$`));
	await p.getByRole('button', { name: 'Vzhľad a obrazovky' }).click();
	// Zrušiť in the question keeps the screen and its program
	const sent: string[] = [];
	p.on('request', (r) => { if (r.method() === 'POST') sent.push(r.url()); });
	p.once('dialog', (d) => void d.dismiss());
	await p.getByRole('button', { name: 'Pustiť plátno' }).click();
	await p.evaluate(() => new Promise((done) => requestAnimationFrame(() => done(null))));
	ok(!sent.some((u) => u.includes('pustit')) && (await fetch(`${base}/platno/${kod}/program.json`)).status === 200 && new URL(p.url()).pathname === `/premietanie/${kod}`,
		'Zrušiť pri Pustiť plátno plátno pustilo');
	p.once('dialog', (d) => void d.accept());
	await p.getByRole('button', { name: 'Pustiť plátno' }).click();
	await p.waitForURL(/\/premietanie$/);
	ok(!(await p.getByRole('link', { name: /Kostol/ }).count()), 'pustené plátno ostalo medzi mojimi');
	await screen.locator('.parovanie .kod').waitFor();
	const fresh = await screen.locator('.parovanie .kod').textContent();
	ok(fresh && fresh !== kod && new URL(screen.url()).pathname === `/platno/${fresh}`, `pustené plátno ukazuje kód ${fresh}`);

	// a screen that cannot reach the server when it starts gets its code by itself once it can
	await screen.evaluate(() => localStorage.removeItem('partsheet.platno'));
	const down = (r: Route) => (r.request().method() === 'POST' ? r.abort() : r.continue());
	await box.route('**/platno', down);
	await screen.goto(`${base}/platno`);
	await screen.getByText('Plátno sa nevie spojiť so serverom').waitFor();
	await box.unroute('**/platno', down);
	await screen.waitForURL(/\/platno\/[A-Z2-9]{6}$/, { timeout: 20000 });
	await screen.locator('.parovanie .kod').waitFor();
	ok(!errors.length, `chyby na stránke: ${errors.join('; ')}`);
} finally {
	await browser.close();
}

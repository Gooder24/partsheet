// features/mazanie.md in a browser. Run through features/run.ts, which gives PS_BASE, PS_COOKIE and PS_OUT and seeds
// tester's song „Na vymazanie“ (990010), made in Partsheet, and „Zo starého spevníka“ (89999) from the old site.
import path from 'node:path';
import { chromium } from 'playwright-core';

const base = process.env.PS_BASE!;
const out = process.env.PS_OUT!;
const ok = (cond: unknown, what: string) => {
	if (!cond) throw new Error(what);
};

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? '/usr/bin/chromium' });
try {
	const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
	await ctx.addCookies([{ name: 'ps_session', value: process.env.PS_COOKIE!, url: base }]);
	const p = await ctx.newPage();
	const errors: string[] = [];
	p.on('pageerror', (e) => errors.push(String(e)));
	const del = p.getByRole('button', { name: 'Vymazať pieseň' });

	// tester's song from spevnik.mustangy.sk has no such button
	await p.goto(`${base}/chords/song/89999/upravit`);
	await p.getByRole('button', { name: /^Uložiť/ }).waitFor();
	ok(!(await del.count()), 'pieseň zo spevnik.mustangy.sk ponúka Vymazať');

	// declined: the song stays
	await p.goto(`${base}/chords/song/990010/upravit`);
	await p.screenshot({ path: path.join(out, 'mazanie-tlacidlo.png') });
	let asked = '';
	p.once('dialog', (d) => { asked = d.message(); void d.dismiss(); });
	await del.click();
	ok(asked.includes('Na vymazanie'), `otázka: ${asked}`);
	ok(new URL(p.url()).pathname === '/chords/song/990010/upravit', `po Zrušiť je na ${p.url()}`);
	await p.goto(`${base}/chords/song/990010`);
	await p.getByRole('heading', { name: 'Na vymazanie' }).waitFor();

	// confirmed: gone from the song's address, the library and the search
	await p.goto(`${base}/chords/song/990010/upravit`);
	p.once('dialog', (d) => void d.accept());
	await del.click();
	await p.waitForURL((u) => u.pathname === '/chords');
	const gone = await p.goto(`${base}/chords/song/990010`);
	ok(gone?.status() === 404, `vymazaná pieseň vrátila ${gone?.status()}`);
	await p.goto(`${base}/chords?q=${encodeURIComponent('vymazanie')}`);
	ok(!(await p.getByText('Na vymazanie').count()), 'vymazaná pieseň je stále vo vyhľadávaní');
	ok(!errors.length, `chyby na stránke: ${errors.join('; ')}`);
} finally {
	await browser.close();
}

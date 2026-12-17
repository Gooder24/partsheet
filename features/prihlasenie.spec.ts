// features/prihlasenie.md in a browser. Run through features/run.ts, which gives PS_BASE and PS_OUT.
import path from 'node:path';
import { chromium } from 'playwright-core';

const base = process.env.PS_BASE!;
const out = process.env.PS_OUT!;
const ok = (cond: unknown, what: string) => {
	if (!cond) throw new Error(what);
};

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? '/usr/bin/chromium' });
try {
	const p = await browser.newPage({ viewport: { width: 390, height: 700 } });
	const link = p.getByRole('link', { name: 'parodie.dvoriste.xyz' });
	const shown = async (when: string) => {
		const b = await link.boundingBox();
		ok(b && b.y + b.height <= 700, `${when} odkaz na paródie nie je vidno`);
		ok(await link.getAttribute('href') === 'https://parodie.dvoriste.xyz/kontrola', `${when} odkaz vedie na ${await link.getAttribute('href')}`);
	};

	await p.goto(`${base}/kontrola`);
	await p.getByRole('heading', { name: 'Prihlásenie do Partsheetu' }).waitFor();
	await shown('pred prihlásením');

	await p.getByLabel('Meno').fill('niekto z paródií');
	await p.getByLabel('Heslo').fill('heslo z paródií');
	await p.getByRole('button', { name: 'Prihlásiť' }).click();
	await p.getByRole('alert').waitFor();
	await shown('po neúspešnom prihlásení');
	await p.screenshot({ path: path.join(out, 'prihlasenie-parodie.png') });

	await p.goto(`${base}/prihlasenie?spat=/nastavenia`);
	ok(await link.getAttribute('href') === 'https://parodie.dvoriste.xyz/prihlasenie', 'mimo kontroly odkaz nevedie na prihlásenie paródií');
} finally {
	await browser.close();
}

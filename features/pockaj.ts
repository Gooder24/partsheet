// Loaded before a spec when it runs against the Rust server (features/run.ts, SERVER=rust). That server sends the page's
// data and an empty body, and the page draws itself from them, so a spec that reads right after goto or reload would read
// nothing. Here goto and reload end once something is drawn, as a person looks at a page.
import { chromium, type Page } from 'playwright-core';

const launch = chromium.launch.bind(chromium);
chromium.launch = async (options) => {
	const browser = await launch(options);
	const page = await browser.newPage();
	const proto = Object.getPrototypeOf(page) as Page;
	await page.close();
	const drawn = (p: Page) => p.waitForFunction(() => document.querySelector('body > div > :not(script)') || !document.querySelector('body > div > script'));
	const { goto, reload } = proto;
	proto.goto = async function (this: Page, ...a) { const res = await goto.apply(this, a); await drawn(this); return res; };
	proto.reload = async function (this: Page, ...a) { const res = await reload.apply(this, a); await drawn(this); return res; };
	return browser;
};

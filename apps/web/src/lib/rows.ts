// A long list drawn a part at a time (the library, src/routes/[mode=song]/+page.svelte): the first screen at once, the rest
// in small steps while the browser is idle. Whoever comes back to the list finds it where they left it.

/** More than a tall screen shows. */
export const FIRST_ROWS = 24;
/** What a search or a filter starts with: the rest of the screen follows in the next frames. */
const NEXT_ROWS = 4;
// rows added in one step: few enough that a slow phone draws them between two key presses, more where it goes fast
let step = 4;
const QUICK = 5, SLOW = 12;
/** Nothing is added this long after a key press, so the letters come first. */
const TYPING = 400;

const KEY = 'partsheet.rows';
/** The lists left lately, the last one at the end. */
type Left = { list: string; rows: number; y: number };
const all = (): Left[] => {
	try { return JSON.parse(sessionStorage.getItem(KEY) ?? '[]'); } catch { return []; }
};
const left = (list: string) => all().find((l) => l.list === list) ?? null;

/** How many rows to start with. The page the server sent has the first ones, and the page that starts from it has to match. */
export const beginRows = (list: string) => (typeof document === 'undefined' || document.readyState !== 'complete' ? FIRST_ROWS : Math.max(FIRST_ROWS, left(list)?.rows ?? 0));
/** The same for another list on the same page; back: the browser's Späť, which scrolls to where the list was. */
export const nextRows = (list: string, back: boolean) => Math.max(NEXT_ROWS, (back && left(list)?.rows) || 0);

/** Remembers how far down the list is scrolled; gives back how many rows that takes. */
export function leaveRows(list: string, el: HTMLElement | undefined) {
	// the rows go down the page, so the first one under the screen is found by halving
	let rows = 0;
	for (let end = el?.children.length ?? 0; rows < end; ) {
		const mid = (rows + end) >> 1;
		if (el!.children[mid].getBoundingClientRect().top < innerHeight) rows = mid + 1;
		else end = mid;
	}
	rows += 4;
	const lists = [...all().filter((l) => l.list !== list).slice(-9), { list, rows, y: scrollY }];
	try { sessionStorage.setItem(KEY, JSON.stringify(lists)); } catch { /* no storage: the list starts at its top */ }
	return rows;
}

/** After a reload or Späť from another site the browser no longer has the rows it was scrolled to. */
export function rowsOnReturn(list: string) {
	const type = (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type;
	return document.readyState !== 'complete' && (type === 'reload' || type === 'back_forward') ? left(list) : null;
}

/** Adds the next rows once the browser is idle: `add` gets how many and is done when they are on the page. */
export const moreRows = (add: (n: number) => Promise<void>) => later(async () => {
	const from = performance.now();
	await add(step);
	const took = performance.now() - from;
	step = took < QUICK ? Math.min(step * 2, 64) : took > SLOW ? Math.max(step >> 1, 1) : step;
});

let typed = 0;
if (typeof document !== 'undefined') addEventListener('keydown', (e) => (typed = e.key === 'Enter' ? 0 : performance.now()), { capture: true, passive: true });

/** Runs f once the browser is idle and nobody types; the returned function takes it back. */
export function later(f: () => void) {
	let undo = () => {};
	const idle = () => {
		if (typeof requestIdleCallback !== 'function') return wait(f, 30);
		const id = requestIdleCallback(f, { timeout: 300 });
		undo = () => cancelIdleCallback(id);
	};
	const wait = (f: () => void, ms: number) => {
		const id = setTimeout(f, ms);
		undo = () => clearTimeout(id);
	};
	const left = typed ? typed + TYPING - performance.now() : 0;
	if (left > 0) wait(idle, left);
	else idle();
	return () => undo();
}

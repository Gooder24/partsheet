// A long list drawn a part at a time (the library, src/routes/[mode=song]/+page.svelte, and a songbook,
// src/routes/manager/[id=id]/+page.svelte): the first screen at once, the rest in small steps while the browser is idle.

/** More than a tall screen shows; the server sends as many. */
export const FIRST_ROWS = 24;
/** What a search or a filter starts with: the rest of the screen follows in the next frames. */
export const NEXT_ROWS = 4;
/** What a songbook opened from another page starts with: the screen of a phone. */
export const PHONE_ROWS = 8;
// rows added in one step: few enough that a slow phone draws them between two letters, more where it goes fast
let step = 4;
const QUICK = 5, SLOW = 12;
/** Nothing is added this long after a letter typed in the search, so the letters come first. */
const TYPING = 400;

/** How many rows it takes to draw the list down to the bottom of the screen, and a few more. */
export function rowsSeen(list: ArrayLike<Element> = []) {
	// the rows go down the page, so the first one under the screen is found by halving
	let rows = 0;
	for (let end = list.length; rows < end; ) {
		const mid = (rows + end) >> 1;
		if (list[mid].getBoundingClientRect().top < innerHeight) rows = mid + 1;
		else end = mid;
	}
	return rows + 4;
}

/** Adds the next rows once the browser is idle: `add` gets how many and is done when they are on the page. */
export const moreRows = (add: (n: number) => Promise<void>) => later(async () => {
	const from = performance.now();
	await add(step);
	const took = performance.now() - from;
	step = took < QUICK ? Math.min(step * 2, 64) : took > SLOW ? Math.max(step >> 1, 1) : step;
});

let typed = 0;
if (typeof document !== 'undefined') addEventListener('keydown', (e) => (typed = e.key !== 'Enter' && e.target instanceof HTMLInputElement ? performance.now() : 0), { capture: true, passive: true });

/** Runs f once the browser is idle and nobody types; the returned function takes it back. */
export function later(f: () => void) {
	let undo = () => {};
	const wait = (ms: number) => {
		const id = setTimeout(go, ms);
		undo = () => clearTimeout(id);
	};
	const go = () => {
		const left = typed ? typed + TYPING - performance.now() : 0;
		if (left > 0) wait(left);
		else f();
	};
	if (typeof requestIdleCallback === 'function') {
		const id = requestIdleCallback(go, { timeout: 300 });
		undo = () => cancelIdleCallback(id);
	} else wait(30);
	return () => undo();
}

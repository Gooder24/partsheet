// A horizontal swipe on the song sheet goes to the previous or next song of the list it was opened from.

export type Touchpoint = { x: number; y: number; t: number };
export type SwipeTo = 'prev' | 'next';

const MIN_DISTANCE = 70; // px the finger has to travel sideways
const MAX_TIME = 700; // ms, a slow drag is reading or selecting, not a swipe
const EDGE = 24; // px at the screen edges belong to the system back gesture (iOS, Android)

/**
 * What a finished touch means. `canScroll` says whether the content under the finger could still scroll the way
 * the finger moved when the touch started (a long chord line): then the text scrolls and the song stays.
 */
export function swipeTo(start: Touchpoint, end: Touchpoint, viewportWidth: number,
	canScroll: (towards: 'left' | 'right') => boolean = () => false): SwipeTo | null {
	if (start.x < EDGE || start.x > viewportWidth - EDGE) return null;
	const dx = end.x - start.x;
	const dy = end.y - start.y;
	if (Math.abs(dx) < MIN_DISTANCE || Math.abs(dx) < 2 * Math.abs(dy) || end.t - start.t > MAX_TIME) return null;
	// finger to the left reveals what is right of the content: scrolled text first, then the next song
	if (dx < 0) return canScroll('right') ? null : 'next';
	return canScroll('left') ? null : 'prev';
}

/** Horizontal scroll room, per direction, of every scrollable element between `target` and `root`. */
function scrollRoom(target: EventTarget | null, root: HTMLElement) {
	const room = { left: false, right: false };
	for (let el = target instanceof Element ? target : null; el && el !== root.parentElement; el = el.parentElement) {
		if (el.scrollWidth <= el.clientWidth + 1) continue;
		if (el.scrollLeft > 1) room.left = true;
		if (el.scrollLeft < el.scrollWidth - el.clientWidth - 1) room.right = true;
	}
	return room;
}

/** Svelte action: `use:swipe={(to) => …}`. One finger only; a second finger (pinch zoom) cancels. */
export function swipe(node: HTMLElement, onswipe: (to: SwipeTo) => void) {
	let handler = onswipe;
	let start: Touchpoint | null = null;
	let room = { left: false, right: false };

	const ontouchstart = (e: TouchEvent) => {
		if (e.touches.length !== 1) { start = null; return; }
		const t = e.touches[0];
		start = { x: t.clientX, y: t.clientY, t: e.timeStamp };
		room = scrollRoom(e.target, node);
	};
	const ontouchend = (e: TouchEvent) => {
		if (!start || e.touches.length) { start = null; return; }
		const t = e.changedTouches[0];
		const to = swipeTo(start, { x: t.clientX, y: t.clientY, t: e.timeStamp }, window.innerWidth, (d) => room[d]);
		start = null;
		if (to) handler(to);
	};
	const cancel = () => { start = null; };

	node.addEventListener('touchstart', ontouchstart, { passive: true });
	node.addEventListener('touchend', ontouchend, { passive: true });
	node.addEventListener('touchcancel', cancel, { passive: true });
	return {
		update(next: (to: SwipeTo) => void) { handler = next; },
		destroy() {
			node.removeEventListener('touchstart', ontouchstart);
			node.removeEventListener('touchend', ontouchend);
			node.removeEventListener('touchcancel', cancel);
		}
	};
}

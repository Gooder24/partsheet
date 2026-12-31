/** Calls `stlacene` when Ctrl is pressed and let go by itself, not as a part of Ctrl+C or Ctrl with the mouse. */
export function samCtrl(stlacene: () => void) {
	let sam = false;
	const dole = (e: KeyboardEvent) => { sam = e.key === 'Control' && !e.altKey && !e.metaKey && !e.shiftKey && (sam || !e.repeat); };
	const hore = (e: KeyboardEvent) => {
		if (e.key === 'Control' && sam) stlacene();
		sam = false;
	};
	const nie = () => { sam = false; };
	addEventListener('keydown', dole, true);
	addEventListener('keyup', hore, true);
	for (const co of ['pointerdown', 'wheel', 'blur'] as const) addEventListener(co, nie, { capture: true, passive: true });
	return () => {
		removeEventListener('keydown', dole, true);
		removeEventListener('keyup', hore, true);
		for (const co of ['pointerdown', 'wheel', 'blur'] as const) removeEventListener(co, nie, true);
	};
}

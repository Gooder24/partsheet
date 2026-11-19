// Keeps the screen on while a song is open (Screen Wake Lock: Chrome and Firefox on Android, Safari from iOS 16.4).
// The browser drops the lock whenever the page is hidden, so it is taken again when the page comes back.

export const canKeepAwake = () => typeof navigator !== 'undefined' && 'wakeLock' in navigator;

/** Holds the lock until the returned function is called. */
export function keepAwake(): () => void {
	if (!canKeepAwake()) return () => {};
	let lock: WakeLockSentinel | null = null;
	let asking = false;
	let stopped = false;

	const take = async () => {
		if (stopped || lock || asking || document.visibilityState !== 'visible') return;
		asking = true;
		try {
			lock = await navigator.wakeLock.request('screen');
			lock.addEventListener('release', () => { lock = null; });
			if (stopped) lock.release();
		} catch {
			// some browsers want a tap first: try again on the next one
			document.addEventListener('pointerdown', take, { once: true });
		} finally {
			asking = false;
		}
	};
	const onvisible = () => { if (document.visibilityState === 'visible') take(); };

	document.addEventListener('visibilitychange', onvisible);
	take();
	return () => {
		stopped = true;
		document.removeEventListener('visibilitychange', onvisible);
		document.removeEventListener('pointerdown', take);
		lock?.release();
		lock = null;
	};
}

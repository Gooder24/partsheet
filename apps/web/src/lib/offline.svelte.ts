// The phone's offline copy of the songbook, as the service worker reports it (src/service-worker).
import { version } from '$app/env';
import { invalidateAll } from '$app/navigation';
import { page } from '$app/state';

export type OfflineStatus = { saved: number; total: number; running: boolean; failed: boolean };
export const offline: OfflineStatus & { supported: boolean } = $state({ saved: 0, total: 0, running: false, failed: false, supported: false });

// the pages the worker puts together from the songbook in the phone
const MADE = ['/[mode=song]', '/[mode=song]/song/[id=id]', '/manager', '/manager/[id=id]'];

/** Asks the service worker to bring the copy up to date and listens to its progress; the root layout calls it once. */
export async function startOffline() {
	if (!('serviceWorker' in navigator)) return;
	offline.supported = true;
	navigator.serviceWorker.addEventListener('message', (e) => {
		if (e.data?.type === 'offline') Object.assign(offline, e.data.status);
		// the page came from the phone and the server has something newer since (a song someone edited, a sign-out elsewhere)
		if (e.data?.type === 'changed' && MADE.includes(page.route.id ?? '')) invalidateAll();
	});
	if (await replaceStaleWorker()) return;
	// without this, Safari and Chrome may clear the copy when the phone runs low on space
	navigator.storage?.persist?.().catch(() => {});
	const reg = await navigator.serviceWorker.ready;
	reg.active?.postMessage({ type: 'sync' });
	// a download stops when the signal goes or the browser stops the worker. An open app asks again every minute: the worker
	// goes on where it stopped and otherwise checks for changed songs at most every half hour (RESYNC in the worker)
	setInterval(() => reg.active?.postMessage({ type: 'sync' }), 60 * 1000);
}

/**
 * A worker from an older build can keep a phone on the old app for good: Safari kept one that asked for pages this
 * build no longer has, and the page showed 404. When the worker in charge is not this build's, this build's worker is
 * installed over it and the page reloads once it takes over; it then clears the old copies itself (activate). Until
 * then, and when it cannot install (no or a weak signal), the old worker and its songbook stay, so the app still
 * starts. Returns true while a new worker is installing.
 */
async function replaceStaleWorker() {
	const worker = navigator.serviceWorker.controller;
	if (!worker) return false;
	const answer = await new Promise<string | null>((resolve) => {
		const timer = setTimeout(() => resolve(null), 3000);
		navigator.serviceWorker.addEventListener('message', function onVersion(e) {
			if (e.data?.type !== 'version') return;
			clearTimeout(timer);
			navigator.serviceWorker.removeEventListener('message', onVersion);
			resolve(e.data.version);
		});
		worker.postMessage({ type: 'version' });
	});
	if (answer === version) return false;
	// a worker of a newer build is fine, the page is merely older; only one reload per tab in case this keeps failing
	if (answer !== null || sessionStorage.getItem('stale-worker-reset')) return false;
	sessionStorage.setItem('stale-worker-reset', '1');
	const reg = await navigator.serviceWorker.getRegistration();
	await reg?.update().catch(() => {});
	if (!reg?.installing && !reg?.waiting) return false;
	navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
	return true;
}

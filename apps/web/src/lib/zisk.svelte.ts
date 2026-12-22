// „+5 XP · Overené počúvaním“: what the last action earned. The server leaves it in a short-lived cookie
// (hooks.server.ts), so it survives the redirect after a save and never gets into a page the phone keeps.
import { ZISK_COOKIE, type Zisk } from './zoznam.ts';

export const zisk = $state<{ teraz: Zisk[] }>({ teraz: [] });
let casovac: ReturnType<typeof setTimeout> | undefined;

export function nacitajZisk() {
	const v = document.cookie.split('; ').find((c) => c.startsWith(`${ZISK_COOKIE}=`))?.slice(ZISK_COOKIE.length + 1);
	if (!v) return;
	document.cookie = `${ZISK_COOKIE}=; Path=/; Max-Age=0`;
	try {
		zisk.teraz = JSON.parse(decodeURIComponent(v));
	} catch {
		return;
	}
	clearTimeout(casovac);
	casovac = setTimeout(() => (zisk.teraz = []), 7000);
}

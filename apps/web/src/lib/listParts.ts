// What each person can hide on the song cards (Nastavenia › Zoznam piesní). The title always shows.
// The hidden parts live in the `hide` cookie, so the server renders the cards right on the first paint;
// hooks.server.ts copies them to <html data-hide> and app.css hides the matching `.p-*` parts.

import { SITE } from './web.ts';

export const LIST_PARTS = [
	['artist', 'Interpret'],
	['difficulty', 'Obtiažnosť'],
	['tags', SITE.duchovne ? 'Zaradenie' : 'Tagy'],
	['instruments', 'Nástroje'],
	['views', 'Zobrazenia'],
	['category', 'Kategória']
] as const;

export type ListPart = (typeof LIST_PARTS)[number][0];

const KNOWN = new Set<string>(LIST_PARTS.map(([k]) => k));

/** The hidden parts from a cookie value; anything unknown is dropped. */
export const parseHide = (value: string | undefined): ListPart[] =>
	(value ?? '').split(/[\s,]+/).filter((k): k is ListPart => KNOWN.has(k));

/** Saves the hidden parts in this browser and applies them to the page at once. */
export function saveHide(hidden: ListPart[]) {
	const value = hidden.join(' ');
	const secure = location.protocol === 'https:' ? '; secure' : '';
	document.cookie = `hide=${encodeURIComponent(value)}; path=/; max-age=31536000; samesite=lax${secure}`;
	document.documentElement.dataset.hide = value;
}

/** What this browser hides. */
export function hiddenHere() {
	const raw = document.cookie.split('; ').find((c) => c.startsWith('hide='))?.slice(5);
	return parseHide(raw && decodeURIComponent(raw));
}

/** Puts the cookie's hidden parts on <html> again: a page from the back-forward cache or the service worker
 *  carries the value it had when it was rendered. The root layout calls it on start and on every pageshow. */
export function applyHide() {
	document.documentElement.dataset.hide = hiddenHere().join(' ');
}

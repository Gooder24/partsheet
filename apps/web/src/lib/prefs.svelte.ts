// What each person sets for themselves in the Zobrazenie (Aa) panel, kept in this browser.
// Until accounts arrive (E1) it lives in localStorage; the server renders the defaults and the page
// switches to the stored values once it runs in the browser.

export type Prefs = {
	/** the Predošlá/Ďalšia bar at the top, under the header; off unless someone turns it on */
	navBar: boolean;
	/** keep the screen on while a song is open */
	keepAwake: boolean;
	/** text size of a song, 1 = as designed */
	textScale: number;
	/** shrink the chord sheet, then wrap chords with their words to fit the screen */
	fitWidth: boolean;
	/** semitones per song id */
	transpose: Record<string, number>;
	/** the part Noty shows (lib/notes/parts.ts); null: the one from Môj part */
	part: string | null;
	/** what a tab plays under the tune (lib/notes/strings.ts) */
	tabStyle: string;
	/** tabs without a capo, for whoever has none */
	noCapo: boolean;
	/** the heligónka with a second voice under the tune */
	twoVoices: boolean;
	/** Posun, how fast the song scrolls by itself: 1 to 5 */
	scrollSpeed: number;
};

const KEY = 'partsheet.prefs';
const defaults = (): Prefs => ({ navBar: false, keepAwake: true, textScale: 1, fitWidth: true, transpose: {}, part: null, tabStyle: 'basy', noCapo: false, twoVoices: true, scrollSpeed: 2 });

export const prefs: Prefs = $state(defaults());

let loaded = false;

/** Reads the stored values; the root layout calls it once in the browser. */
export function loadPrefs() {
	if (loaded) return;
	loaded = true;
	try { Object.assign(prefs, defaults(), JSON.parse(localStorage.getItem(KEY) ?? '{}')); } catch { /* keep defaults */ }
}

export function savePrefs() {
	if (!loaded) return;
	try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* storage full or off: it lasts until reload */ }
}

export const TEXT_SCALES = [0.8, 0.9, 1, 1.15, 1.3, 1.5, 1.75, 2];

/** One step bigger (+1) or smaller (-1) along TEXT_SCALES. */
export function stepTextScale(by: 1 | -1) {
	const i = TEXT_SCALES.findIndex((x) => x >= prefs.textScale - 0.001);
	prefs.textScale = TEXT_SCALES[Math.max(0, Math.min(TEXT_SCALES.length - 1, (i < 0 ? 2 : i) + by))];
	savePrefs();
}

export function setTranspose(songId: number, steps: number) {
	// -11..11 is every key; 12 is the same key again
	const s = ((steps % 12) + 12) % 12;
	const normal = s > 6 ? s - 12 : s;
	if (normal) prefs.transpose[songId] = normal;
	else delete prefs.transpose[songId];
	savePrefs();
}

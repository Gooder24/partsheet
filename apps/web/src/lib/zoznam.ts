// The catalogue at /zoznam: what a row is, its six states and the XP rules. Shared by the page, the server and
// scripts/sync-zoznam.mjs, so nothing here touches a database.

export const STAVY = [
	{ id: 'done', meno: 'Hotové' },
	{ id: 'review', meno: 'Na kontrolu' },
	{ id: 'plan', meno: 'V pláne' },
	{ id: 'work', meno: 'Rozpracované' },
	{ id: 'edge', meno: 'Sporný typ' },
	{ id: 'none', meno: 'Nespracované' }
] as const;
export type Stav = (typeof STAVY)[number]['id'];
export const isStav = (s: unknown): s is Stav => STAVY.some((x) => x.id === s);
export const menoStavu = (id: Stav) => STAVY.find((s) => s.id === id)!.meno;

export const VYSKYT = [
	{ id: 'vsetky', meno: 'Všetky' },
	{ id: 'oba', meno: 'Spotify + YT' },
	{ id: 'sp', meno: 'Len Spotify' },
	{ id: 'yt', meno: 'Len YT' },
	{ id: 'v', meno: 'V spevníku' },
	{ id: 'mimo', meno: 'Chýba v spevníku' }
] as const;
export type Vyskyt = (typeof VYSKYT)[number]['id'];

export const KTO = [
	{ id: 'vsetky', meno: 'Všetky' },
	{ id: 'volne', meno: 'Voľné' },
	{ id: 'moje', meno: 'Moje' }
] as const;
export type Kto = (typeof KTO)[number]['id'];

/** What each action earns; one action on one song earns it once. */
export const XP = {
	overenie: { body: 25, popis: 'Pieseň overená s nahrávkou' },
	zaradenie: { body: 20, popis: 'Pieseň zo zoznamu je v spevníku' },
	odkaz: { body: 10, popis: 'Doplnený odkaz' },
	sporny: { body: 10, popis: 'Vyriešený sporný typ' },
	pocuvanie: { body: 5, popis: 'Overené počúvaním' }
} as const;
export type XpTyp = keyof typeof XP;
export type Zisk = { body: number; popis: string };
export const ZISK_COOKIE = 'ps_xp';

/** Listening earns XP for this many songs a day, and a verdict counts after this many seconds of listening. */
export const POCUVANI_DENNE = 10;
export const POCUVAT_SEKUND = 30;
/** The choir's goal for a week: this many rewarded steps together. */
export const CIEL_TYZDNA = 25;

// level n needs 25 × n² XP (docs/DESIGN.md, „Ľudia“)
export const xpLevelu = (n: number) => 25 * n * n;
export const levelZ = (xp: number) => Math.floor(Math.sqrt(Math.max(0, xp) / 25));
/** The level a nickname may have its own colour from. */
export const LEVEL_FARBY = 20;
export const FARBY_PREZYVOK: Record<string, string> = {
	toner: '#15181C', malina: '#AD2A68', med: '#8A5A00', mach: '#56661A', smrek: '#1E6B47', tyrkys: '#0E6B78', jazero: '#1F57B5', slivka: '#6A3FA5'
};

/** The id of a YouTube video from any link to it (watch, short, embed, live, YouTube Music), or null. */
export function ytId(raw: string | null | undefined): string | null {
	const s = (raw ?? '').trim();
	return /^(?:https?:\/\/)?(?:(?:www|m|music)\.)?(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#\s]*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{11})(?![\w-])/i.exec(s)?.[1] ?? null;
}
/** The id of a Spotify track from its link (also open.spotify.com/intl-sk/track/…) or spotify:track:…, or null. */
export function spotifyId(raw: string | null | undefined): string | null {
	const s = (raw ?? '').trim();
	return /^(?:https?:\/\/)?open\.spotify\.com\/(?:intl-[a-z]+\/)?track\/([A-Za-z0-9]{22})(?![A-Za-z0-9])/.exec(s)?.[1] ?? /^spotify:track:([A-Za-z0-9]{22})$/.exec(s)?.[1] ?? null;
}
export const ytOdkaz = (id: string) => `https://www.youtube.com/watch?v=${id}`;

/** Text as it is compared and searched: no diacritics, case, punctuation or zero-width characters. */
export const zjednodus = (s: string) =>
	s.replace(/[\u200b-\u200f\u2060\ufeff\u00ad]/g, '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// what says how a song was recorded, not which song it is; a remix or a part in brackets stays, it may be another song
const NAHRAVKA = String.raw`(?:live|na[zž]ivo|official|oficialn[ey]|lyrics?|acoustic|akustick[aáy]|audio|video)`;
const V_ZATVORKE = new RegExp(String.raw`[(\[]\s*(?:${NAHRAVKA}\b[^)\]]*|(?:feat|ft)\.?\s[^)\]]*)[)\]]`, 'giu');
const ZA_POMLCKOU = new RegExp(String.raw`\s[-–]\s*${NAHRAVKA}\b.*$`, 'iu');
export const klucNazvu = (title: string) => zjednodus(title.replace(V_ZATVORKE, ' ').replace(ZA_POMLCKOU, '')).replace(/ /g, '');
const INAK: Record<string, string> = { lch: 'lamacskechvaly', janazu: 'janazubajova' };
/** Everyone named as the artist, each as it is compared: „Piar Music“ and „PiarMusic“ are one, so are „J. Slovák - ESPÉ“ and „ESPE“. */
export const klucInterpretov = (artist: string | null | undefined) =>
	(artist ?? '').split(/\s*[,;&/]\s*|\s+[-–]\s+|\s+(?:feat|ft)\.?\s+/i).map((a) => zjednodus(a).replace(/ /g, '')).filter(Boolean).map((a) => INAK[a] ?? a);

export type Akcia = { href: string; text: string; dlhy: string; druh: 'hraj' | 'over' | 'otvor' | 'pridaj' };
/** The one step a row offers: play a finished song, check one that waits, add one that is missing. A disputed one is
 *  decided in its detail first. */
export function akcia(
	r: { key: string; stav: Stav; yt: string | null; piesen: { id: number; upravi: boolean; video: boolean } | null },
	prihlaseny: boolean, web: { import: boolean; modNavstevnika: string }
): Akcia | null {
	if (r.piesen) {
		const stranka = `/${prihlaseny ? 'chords' : web.modNavstevnika}/song/${r.piesen.id}`;
		if (r.stav === 'done') return { href: stranka, text: 'Zahrať', dlhy: 'Zahrať', druh: 'hraj' };
		if (r.stav !== 'edge' && r.piesen.upravi) return { href: `/chords/song/${r.piesen.id}${r.piesen.video ? '/kontrola' : ''}`, text: 'Overiť', dlhy: r.piesen.video ? 'Overiť s videom' : 'Overiť v spevníku', druh: 'over' };
		return { href: stranka, text: 'Otvoriť', dlhy: 'Otvoriť v spevníku', druh: 'otvor' };
	}
	if (r.stav === 'edge') return null;
	const key = encodeURIComponent(r.key);
	const kam = !web.import ? `/chords/nova?zoznam=${key}` : r.yt ? `/chords/import?url=${encodeURIComponent(ytOdkaz(r.yt))}&zoznam=${key}` : `/chords/import?zoznam=${key}`;
	const rucne = web.import && !r.yt;
	return { href: prihlaseny ? kam : `/prihlasenie?spat=${encodeURIComponent(kam)}`, text: rucne ? 'Pridať ručne' : '+ Do spevníka', dlhy: rucne ? 'Pridať ručne z textu alebo odkazu' : 'Pridať do spevníka', druh: 'pridaj' };
}

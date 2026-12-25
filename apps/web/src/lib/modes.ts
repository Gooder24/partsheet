import { SITE } from './web.ts';

// The five modes; `text` is the colour of song titles in that mode, strong enough for text on paper. The tab in the header is the brand button and the only mode switch (docs/DESIGN.md).
const ALL = [
	{ id: 'lyrics', label: 'Texty', color: 'texty', text: 'texty-tlac', key: '1', hint: 'Len text, bez akordov a capa' },
	{ id: 'chords', label: 'Akordy', color: 'akordy', text: 'akordy-tlac', key: '2', hint: 'Akordy s capom a tóninou' },
	{ id: 'notes', label: 'Noty', color: 'noty', text: 'noty-tlac', key: '3', hint: 'Noty pre tvoj part' },
	{ id: 'manager', label: 'Spevníky', color: 'spevniky', text: 'toner', key: '4', hint: 'Spevníky, zmeny a skupina' },
	{ id: 'zoznam', label: 'Zoznam', color: 'zoznam', text: 'toner', key: '5', hint: 'Čo už máme a čo ešte treba spracovať' }
] as const;
/** The modes this site has. */
export const MODES = ALL.filter((m) => m.id !== 'zoznam' || SITE.zoznam);
/** The modes this person may open: where a visitor reads only words, the rest is behind signing in (hooks.server.ts). */
export const modesFor = (signedIn: boolean) => MODES.filter((m) => signedIn || !SITE.hostTexty || m.id === 'lyrics' || m.id === 'zoznam');
/** The mode the site opens in the first time. */
export const FIRST: SongMode = SITE.hostTexty ? 'lyrics' : 'chords';

export type Mode = (typeof ALL)[number]['id'];
export type SongMode = Exclude<Mode, 'manager' | 'zoznam'>;

export const isMode = (s: string | undefined): s is Mode => MODES.some((m) => m.id === s);
export const isSongMode = (s: string | undefined): s is SongMode => isMode(s) && s !== 'manager' && s !== 'zoznam';
export const modeOf = (id: Mode) => ALL.find((m) => m.id === id)!;

/** Where the same thing lives in another mode: a song stays the song, a search stays the search. */
export function switchPath(url: { pathname: string; search: string }, to: Mode): string {
	const [, from, ...rest] = url.pathname.split('/');
	if (!isSongMode(to) || !isSongMode(from)) return `/${to}`;
	return `/${to}${rest.length ? '/' + rest.join('/') : ''}${url.search}`;
}

// What /zoznam says and offers on this site. The rest of the catalogue is the same code on every site that has one.
import { SITE, web } from './web.ts';

type Web = { nadpis: string; spotify: string; youtube?: { url: string; hotovy: string | null }; modNavstevnika: 'chords' | 'lyrics' };
export const WEB: Web = {
	/** where a visitor plays a song */
	modNavstevnika: SITE.hostTexty ? 'lyrics' : 'chords',
	// spotify: the playlist the list comes from, which anyone can save to their library
	...(web === 'parodie'
		? {
			nadpis: 'Zoznam paródií', spotify: 'https://open.spotify.com/playlist/1oUiQjLXgYirbDVV3vKOyW',
			// the same songs on YouTube Music, filled day by day; `hotovy` is when it will have them all, null once it has
			youtube: { url: 'https://music.youtube.com/playlist?list=PLKtKwbfiqVJs', hotovy: '11.\u00a0januára' }
		}
		: { nadpis: 'Zoznam kresťanských piesní', spotify: 'https://open.spotify.com/playlist/471Tb495uB4UkVzsGt0U4t' })
};

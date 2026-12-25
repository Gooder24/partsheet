// What /zoznam says and offers on this site. The rest of the catalogue is the same code on both branches.
export const WEB = {
	nazov: 'Dvorište',
	nadpis: 'Zoznam paródií',
	/** where a visitor plays a song: on the Dvorište branch chords are only for someone signed in */
	modNavstevnika: 'lyrics',
	/** whether a recording can be imported from its link (/chords/import); without it a song is added in the editor */
	import: false,
	/** the playlist the list comes from, which anyone can save to their library */
	spotify: 'https://open.spotify.com/playlist/1oUiQjLXgYirbDVV3vKOyW'
} as { nazov: string; nadpis: string; spotify: string; modNavstevnika: 'chords' | 'lyrics'; import: boolean };

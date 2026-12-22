// What /zoznam says and offers on this site. The rest of the catalogue is the same code on both branches.
export const WEB = {
	nazov: 'Partsheet',
	nadpis: 'Zoznam kresťanských piesní',
	/** where a visitor plays a song: on the Dvorište branch chords are only for someone signed in */
	modNavstevnika: 'chords',
	/** whether a recording can be imported from its link (/chords/import); without it a song is added in the editor */
	import: true
} as { nazov: string; nadpis: string; modNavstevnika: 'chords' | 'lyrics'; import: boolean };

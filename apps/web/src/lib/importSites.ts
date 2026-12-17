// The sites the import reads a song from, as the import page lists them. What `gets` promises is checked on the
// real sites by `node scripts/import-live.ts`; when it passes after a change here, move CHECKED to that day.
export type Found = 'názov' | 'interpret' | 'akordy' | 'refrén' | 'capo' | 'video';
export type ImportSite = { id: string; name: string; url: string; gets: Found[]; note?: string; /** songs that together show all of `gets` */ examples: string[] };

export const CHECKED = '2026-12-17';

export const SITES: ImportSite[] = [
	{
		id: 'worship', name: 'Worship Leader', url: 'https://songs.worshipleaderapp.com/', gets: ['názov', 'interpret', 'akordy', 'refrén', 'capo', 'video'],
		examples: ['https://songs.worshipleaderapp.com/#songinfo?song_id=62757', 'https://songs.worshipleaderapp.com/#songinfo?song_id=62834']
	},
	{
		id: 'proscholy', name: 'ProScholy.cz', url: 'https://zpevnik.proscholy.cz/', gets: ['názov', 'interpret', 'akordy', 'refrén', 'capo', 'video'],
		examples: ['https://zpevnik.proscholy.cz/pisen/113', 'https://zpevnik.proscholy.cz/pisen/100']
	},
	{ id: '4334', name: '4334.sk', url: 'https://4334.sk/piesne/', gets: ['názov', 'interpret', 'akordy', 'refrén', 'video'], examples: ['https://4334.sk/piesne/davam-vsetko/'] },
	{
		id: 'mladeznicky', name: 'Mládežnícky spevník', url: 'https://www.mladeznickyspevnik.sk/', gets: ['názov', 'interpret', 'akordy', 'refrén', 'video'],
		examples: ['https://www.mladeznickyspevnik.sk/song/show?songId=329']
	},
	{ id: 'brnkni', name: 'Brnkni.cz', url: 'https://www.brnkni.cz/', gets: ['názov', 'interpret', 'akordy', 'refrén'], examples: ['https://www.brnkni.cz/k/karel-kryl/andel/'] },
	{
		id: 'youtube', name: 'YouTube', url: 'https://www.youtube.com/', gets: ['názov', 'interpret', 'akordy', 'video'], note: 'z nahrávky, niekoľko minút',
		examples: ['https://www.youtube.com/watch?v=OcNqw9Xc5sg']
	},
	{
		id: 'chordify', name: 'Chordify', url: 'https://chordify.net/', gets: ['názov', 'interpret', 'akordy', 'video'], note: 'z nahrávky, niekoľko minút',
		examples: ['https://chordify.net/chords/rods-voda']
	}
];

/** These show a song only to a browser: the import says to copy it into Text. */
export const PASTE_ONLY = [
	{ id: 'supermusic', name: 'Supermusic', url: 'https://www.supermusic.cz/', example: 'https://www.supermusic.cz/piesen.php?id=1059' },
	{ id: 'pisnicky', name: 'Pisnicky-akordy.cz', url: 'https://www.pisnicky-akordy.cz/', example: 'https://www.pisnicky-akordy.cz/karel-kryl/andel' }
];

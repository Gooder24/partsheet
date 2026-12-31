// Which site this build is. Partsheet has the songs of the choir; VITE_WEB=general builds general.dvoriste.xyz, the same
// app for all other songs, and VITE_WEB=parodie builds parodie.dvoriste.xyz (Dvorište) for parodies. Everything is the
// same code on each of them, the import and the check of songs too; what differs is written here. Each site has its own
// data beside its database.
export type Site = {
	nazov: string;
	/** the name as it is said in a sentence: in it */
	v: string;
	manifest: string;
	/** beside the name of who is signed in, null for none */
	kto: string | null;
	/** Christian songs: Masses, worship and what a song is good for there */
	duchovne: boolean;
	/** has the catalogue at /zoznam (lib/zoznamWeb.ts) */
	zoznam: boolean;
	/** a visitor reads only the words: chords, notes, songbooks and Dark songs are for someone signed in */
	hostTexty: boolean;
	/** anyone can make an account here (/prihlasenie/novy) to add songs; elsewhere the admin adds them */
	ucty: boolean;
	/** default category for new or imported songs when SPEVNIK_CATEGORY is not set */
	kategoria: string;
};
const SITES: Record<string, Site> = {
	partsheet: { nazov: 'Partsheet', v: 'v Partsheete', manifest: '/manifest.webmanifest', kto: 'Zbor Mustangy', duchovne: true, zoznam: true, hostTexty: false, ucty: true, kategoria: 'Duchovné' },
	general: { nazov: 'General', v: 'v Generali', manifest: '/general.webmanifest', kto: null, duchovne: false, zoznam: false, hostTexty: false, ucty: false, kategoria: 'Slovenské' },
	parodie: { nazov: 'Dvorište', v: 'v Dvorišti', manifest: '/dvoriste.webmanifest', kto: 'Paródie', duchovne: false, zoznam: true, hostTexty: true, ucty: false, kategoria: 'Paródie' }
};
export const web = import.meta.env?.VITE_WEB || 'partsheet';
export const SITE = SITES[web]!;

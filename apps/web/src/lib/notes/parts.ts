// The parts Noty can show: one melody, written for the instrument that reads it. A transposing instrument reads
// its part higher than it sounds (a clarinet in B reads a whole tone up), a cello reads it an octave down in the
// bass clef. The icon names are IconOven's; NotesView imports the matching components.

export type Part = {
	id: string;
	/** the word on the chip, as in the editor's instrument chips */
	label: string;
	/** what a player calls the part when it is transposed, e.g. "in B" */
	tuning?: string;
	/** semitones from how the song sounds to how this part is written */
	written: number;
	clef: 'treble' | 'bass';
	/** not a staff but the instrument's own notation: frets, buttons or holes (Tabs.svelte) */
	own?: true;
};

export const PARTS = [
	{ id: 'spev', label: 'spev', written: 0, clef: 'treble' },
	{ id: 'husle', label: 'husle', written: 0, clef: 'treble' },
	{ id: 'flauta', label: 'flauta', written: 0, clef: 'treble' },
	{ id: 'zobcova', label: 'zobcová flauta', written: 0, clef: 'treble' },
	{ id: 'akordeon', label: 'akordeón', written: 0, clef: 'treble' },
	{ id: 'gitara', label: 'gitara', written: 0, clef: 'treble', own: true },
	{ id: 'ukulele', label: 'ukulele', written: 0, clef: 'treble', own: true },
	{ id: 'heligonka', label: 'heligónka', written: 0, clef: 'treble', own: true },
	{ id: 'harmonika', label: 'ústna harmonika', written: 0, clef: 'treble', own: true },
	{ id: 'klarinet', label: 'klarinet', tuning: 'in B', written: 2, clef: 'treble' },
	{ id: 'trubka', label: 'trúbka', tuning: 'in B', written: 2, clef: 'treble' },
	{ id: 'saxofon', label: 'alt saxofón', tuning: 'in Es', written: 9, clef: 'treble' },
	{ id: 'roh', label: 'lesný roh', tuning: 'in F', written: 7, clef: 'treble' },
	{ id: 'violoncelo', label: 'violončelo', written: -12, clef: 'bass' }
] as const satisfies readonly Part[];

/** A song's notes as data/song-notes.json keeps them (lib/server/songNotes.ts). */
export type Notes = { abc: string; by: string; at: string; source: string };

export type PartId = (typeof PARTS)[number]['id'];
export const partOf = (id: string | null | undefined): Part => PARTS.find((p) => p.id === id) ?? PARTS[0];

/** The part a player sees first: the instrument from Môj part when it is one of ours. */
const FROM_MY_PART: Record<string, PartId> = { Violin: 'husle', Saxophone: 'saxofon', Accordion: 'akordeon', Guitar: 'gitara', Ukulele: 'ukulele' };
export const defaultPart = (myInstruments: readonly string[]): PartId =>
	myInstruments.map((i) => FROM_MY_PART[i]).find((p) => p) ?? 'spev';

const SHARP = ['C', 'Cis', 'D', 'Dis', 'E', 'F', 'Fis', 'G', 'Gis', 'A', 'Ais', 'H'];
const FLAT = ['C', 'Des', 'D', 'Es', 'E', 'F', 'Ges', 'G', 'As', 'A', 'B', 'H'];
const PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11, H: 11 };
// major keys spelled with flats; the rest with sharps
const FLAT_MAJORS = new Set([5, 10, 3, 8, 1]);

/** "Dm" (the ABC K: field) moved by semitones, in words as a Slovak musician says it: "e mol", "B dur". */
export function keyName(abcKey: string, by = 0): string {
	const m = /^([A-G])([#b]?)(m(?!aj|ix)|min)?/.exec(abcKey.trim());
	if (!m) return abcKey;
	const minor = !!m[3];
	const pc = (((PC[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + by) % 12) + 12) % 12;
	// spell by the key signature this key has: a minor key spells like its relative major
	const major = minor ? (pc + 3) % 12 : pc;
	const name = (FLAT_MAJORS.has(major) ? FLAT : SHARP)[pc];
	return minor ? `${name.toLowerCase()} mol` : `${name} dur`;
}

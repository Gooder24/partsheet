import { all } from './db.ts';
import { subor } from './subor.ts';
import type { Druh, Nalada, Podla, Polozka, Typ } from '#lib/program/typy.ts';

// A programme (a Mass, an adoration, an evening or morning of worship) is a songbook whose chapters are its places, so
// printing, the phone's copy and the sync know it already. What a songbook cannot hold, its day, prayers, hymn numbers
// and silence, is in data/programy.json next to the database, { "<songbook id>": Ulozeny }, which the sync never
// touches. An entry counts only while its songbook is on the site.
/** A line of a saved programme. Titles of songs and keys are read from the database when it is shown. */
export type Ulozena = Pick<Polozka, 'miesto' | 'nazov' | 'druh' | 'id' | 'modlitba' | 'odkaz' | 'text' | 'zdroj' | 't' | 'a' | 'min'>;
export interface Ulozeny {
	typ: Typ;
	/** "2026-12-20", an evening Mass with texts of its own "2026-12-24v" */
	den: string;
	druh: Druh;
	dlzka: number;
	tema: string;
	/** when it begins, "18:00"; `predvecer`: on the evening before `den`, whose texts it has */
	cas?: string;
	predvecer?: true;
	/** the readings of another Mass: its day and its first reading, "2027-01-06:0" */
	citaniaZ?: string;
	/** how its songs were picked (Zadanie) */
	podla?: Podla;
	nalada?: Nalada;
	ordinar?: string;
	/** a Mass with its readings, prayers and answers (Zadanie) */
	texty?: boolean;
	/** the name a person gave it, '' while it has the one of its day */
	meno: string;
	polozky: Ulozena[];
}

const { look, read, write } = subor<Record<string, Ulozeny>>('programy.json', {});

/** Every programme on the site by the id of its songbook. */
export function programy(): Map<number, Ulozeny> {
	const ulozene = look(), ids = Object.keys(ulozene).map(Number).filter(Number.isInteger);
	if (!ids.length) return new Map();
	return new Map(all<{ id: number }>(`SELECT id FROM songbooks WHERE public = 1 AND id IN (${ids.join(',')})`).map(({ id }) => [id, ulozene[id]]));
}

export function zapisProgram(id: number, p: Ulozeny) {
	const ulozene = read();
	ulozene[id] = p;
	write(ulozene);
}

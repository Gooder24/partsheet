import fs from 'node:fs';
import path from 'node:path';
import { all, dbFile } from './db.ts';
import type { Druh, Polozka, Typ } from '#lib/program/typy.ts';

// A programme (a Mass, an adoration, an evening or morning of worship) is a songbook whose chapters are its places, so
// printing, the phone's copy and the sync know it already. What a songbook cannot hold, its day, prayers, hymn numbers
// and silence, is in data/programy.json next to the database, { "<songbook id>": Ulozeny }, which the sync never
// touches. An entry counts only while its songbook is on the site.
const file = path.join(path.dirname(dbFile), 'programy.json');

/** A line of a saved programme. Titles of songs and keys are read from the database when it is shown. */
export type Ulozena = Pick<Polozka, 'miesto' | 'nazov' | 'druh' | 'id' | 'modlitba' | 't' | 'a' | 'min'>;
export interface Ulozeny {
	typ: Typ;
	/** "2026-12-20", an evening Mass with texts of its own "2026-12-24v" */
	den: string;
	druh: Druh;
	dlzka: number;
	tema: string;
	/** the name a person gave it, '' while it has the one of its day */
	meno: string;
	polozky: Ulozena[];
}
type Subor = Record<string, Ulozeny>;

const read = (): Subor => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {});

/** Every programme on the site by the id of its songbook. */
export function programy(): Map<number, Ulozeny> {
	const ulozene = read(), ids = Object.keys(ulozene).map(Number).filter(Number.isInteger);
	if (!ids.length) return new Map();
	return new Map(all<{ id: number }>(`SELECT id FROM songbooks WHERE public = 1 AND id IN (${ids.join(',')})`).map(({ id }) => [id, ulozene[id]]));
}

export function zapisProgram(id: number, p: Ulozeny) {
	const ulozene = read();
	ulozene[id] = p;
	const tmp = `${file}.${process.pid}.tmp`;
	fs.writeFileSync(tmp, JSON.stringify(ulozene, null, 2) + '\n');
	fs.renameSync(tmp, file);
}

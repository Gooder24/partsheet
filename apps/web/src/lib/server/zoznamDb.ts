// data/zoznam.sqlite, next to the songbook's database: the catalogue of songs, what people changed in it and their XP.
// It is a file of its own because partsheet-sync writes duchovne.sqlite anew every week. `polozky` belongs to
// scripts/sync-zoznam.mjs, which may rewrite it; `rucne`, `pocuvania` and `xp_events` belong to people and the sync only
// ever moves them to a song's new key. No import of ./db.ts here: the script opens files of its own.
import { DatabaseSync } from 'node:sqlite';
import { klucInterpretov, klucNazvu, ytId, type Stav } from '../zoznam.ts';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS polozky (
  key TEXT PRIMARY KEY,                       -- sp:<spotify id>:<position>, yt:<video id>, par:<artist>|<title>
  poradie INTEGER NOT NULL,
  pozicia INTEGER,                            -- the position in the Spotify playlist, as people name it (#49)
  title TEXT NOT NULL,
  artist TEXT NOT NULL DEFAULT '',
  trvanie_ms INTEGER,
  spotify_id TEXT,
  in_spotify INTEGER NOT NULL DEFAULT 0,
  yt_id TEXT,
  zaklad TEXT NOT NULL DEFAULT 'none' CHECK (zaklad IN ('plan', 'edge', 'none')),
  poznamka TEXT,
  len_clen INTEGER NOT NULL DEFAULT 0,        -- seen only by someone signed in
  song_id INTEGER,                            -- found by sparuj(); a person's own choice is in rucne
  aktivna INTEGER NOT NULL DEFAULT 1          -- 0: no longer in the source
);
CREATE INDEX IF NOT EXISTS polozky_poradie ON polozky(poradie);
CREATE TABLE IF NOT EXISTS rucne (
  key TEXT PRIMARY KEY,
  stav TEXT CHECK (stav IN ('plan', 'work', 'edge', 'none')),  -- done and review come from the song itself
  clen TEXT,                                  -- username
  poznamka TEXT,                              -- NULL: the source's note, '': none
  yt_id TEXT,
  spotify_id TEXT,
  song_id INTEGER,                            -- 0: a person said the found song is another one
  sporny_od TEXT,                             -- who marked it „Sporný typ“
  kto TEXT, kedy TEXT
);
CREATE TABLE IF NOT EXISTS pocuvania (
  key TEXT NOT NULL, username TEXT NOT NULL,
  zdroj TEXT NOT NULL,                        -- the video (or Spotify track) that was listened to: a new link is unchecked again
  verdikt TEXT CHECK (verdikt IN ('sedi', 'ina', 'sporny')),   -- NULL: still listening
  zacate INTEGER NOT NULL, kedy TEXT,
  PRIMARY KEY (key, username)
);
CREATE TABLE IF NOT EXISTS xp_events (
  id INTEGER PRIMARY KEY, username TEXT NOT NULL, typ TEXT NOT NULL, ciel TEXT NOT NULL, body INTEGER NOT NULL, kedy TEXT NOT NULL,
  UNIQUE (username, typ, ciel)
);
CREATE INDEX IF NOT EXISTS xp_kedy ON xp_events(kedy);
`;

export function otvorZoznam(file: string) {
	const db = new DatabaseSync(file, { timeout: 5000 });
	// the page reads while the sync writes; with WAL, NORMAL loses at most the last change when the power goes, never the file
	db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA cache_size = -1000; PRAGMA journal_size_limit = 1048576');
	db.exec(SCHEMA);
	return db;
}

/** Runs `f` in one transaction. */
export function naraz<T>(db: DatabaseSync, f: () => T): T {
	db.exec('BEGIN IMMEDIATE');
	try {
		const r = f();
		db.exec('COMMIT');
		return r;
	} catch (e) {
		if (db.isTransaction) db.exec('ROLLBACK');
		throw e;
	}
}

export type Piesen = { id: number; title: string; artist: string | null; youtube: string | null };

// a title of several words says which song it is also without the performer, „Aleluja“ or „Láska“ does not
const vystizny = (title: string) => klucNazvu(title).length >= 9 && title.trim().includes(' ');
/** Someone with this many songs in the songbook and none in the catalogue has songs of their own, not covers of these. */
const VLASTNE_PIESNE = 8;

/** Ties catalogue rows to songs of the songbook: the same video, else the same title by the same artist, else the same
 *  telling title when the songbook names nobody from the catalogue (it often names the author, not who plays it).
 *  A tie holds while its song is there; a row whose song is gone is tied anew or untied. Returns the keys tied now that were not before. */
export function sparuj(db: DatabaseSync, piesne: Piesen[]): string[] {
	const podlaVidea = new Map<string, number>();
	const podlaNazvu = new Map<string, { id: number; kto: string[] }[]>();
	const piesniOd = new Map<string, number>();
	const ids = new Set<number>();
	for (const s of piesne) {
		ids.add(s.id);
		const v = ytId(s.youtube);
		if (v && !podlaVidea.has(v)) podlaVidea.set(v, s.id);
		const k = klucNazvu(s.title), kto = klucInterpretov(s.artist);
		for (const a of kto) piesniOd.set(a, (piesniOd.get(a) ?? 0) + 1);
		if (k) podlaNazvu.set(k, [...(podlaNazvu.get(k) ?? []), { id: s.id, kto }]);
	}
	const rows = db.prepare(`SELECT p.key, p.title, p.artist, p.song_id AS stara, COALESCE(r.yt_id, p.yt_id) AS yt
		FROM polozky p LEFT JOIN rucne r ON r.key = p.key`).all() as { key: string; title: string; artist: string; stara: number | null; yt: string | null }[];
	const zapis = db.prepare('UPDATE polozky SET song_id = ? WHERE key = ?');
	const nove: string[] = [];
	const vKatalogu = new Set(rows.flatMap((r) => klucInterpretov(r.artist)));
	const neznamy = (kto: string[]) => kto.every((a) => !vKatalogu.has(a) && piesniOd.get(a)! < VLASTNE_PIESNE);
	for (const r of rows) {
		const kto = klucInterpretov(r.artist);
		if (r.stara && ids.has(r.stara)) continue;
		const menovci = podlaNazvu.get(klucNazvu(r.title));
		const nasla = (r.yt ? podlaVidea.get(r.yt) : undefined)
			?? menovci?.find((s) => s.kto.some((a) => kto.includes(a)))?.id
			?? (vystizny(r.title) ? menovci?.find((s) => neznamy(s.kto))?.id : undefined)
			?? null;
		if (nasla === r.stara) continue;
		zapis.run(nasla, r.key);
		if (nasla && !r.stara) nove.push(r.key);
	}
	return nove;
}

export type Polozka = {
	key: string; pozicia: number | null; title: string; artist: string; trvanie?: number | null; spotifyId?: string | null; inSpotify: boolean; ytId?: string | null;
	zaklad?: Extract<Stav, 'plan' | 'edge' | 'none'>; poznamka?: string | null; lenClen?: boolean;
	/** the song in the songbook, when the source knows it */
	piesen?: number | null;
};

/** Writes the whole catalogue from its source, in the order given. What people did stays: a song that only moved in the
 *  playlist takes it along to its new key, one that left the source is hidden, not deleted. */
export function naplnKatalog(db: DatabaseSync, polozky: Polozka[], piesne: Piesen[]) {
	const kluce = new Set(polozky.map((p) => p.key));
	if (kluce.size !== polozky.length) throw new Error('dve položky katalógu majú rovnaký kľúč');
	return naraz(db, () => {
		const stare = db.prepare('SELECT key, spotify_id, song_id FROM polozky').all() as { key: string; spotify_id: string | null; song_id: number | null }[];
		const boli = new Map(stare.map((s) => [s.key, s.song_id]));
		const volne = new Map<string, string[]>();
		for (const s of stare) if (s.spotify_id && !kluce.has(s.key)) volne.set(s.spotify_id, [...(volne.get(s.spotify_id) ?? []), s.key]);
		let presunute = 0;
		const vloz = db.prepare(`INSERT INTO polozky (key, poradie, pozicia, title, artist, trvanie_ms, spotify_id, in_spotify, yt_id, zaklad, poznamka, len_clen, song_id, aktivna)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
			ON CONFLICT(key) DO UPDATE SET poradie = excluded.poradie, pozicia = excluded.pozicia, title = excluded.title, artist = excluded.artist, trvanie_ms = excluded.trvanie_ms,
				spotify_id = excluded.spotify_id, in_spotify = excluded.in_spotify, yt_id = excluded.yt_id, zaklad = excluded.zaklad, poznamka = excluded.poznamka,
				len_clen = excluded.len_clen, song_id = COALESCE(excluded.song_id, song_id), aktivna = 1`);
		db.prepare('UPDATE polozky SET aktivna = 0').run();
		polozky.forEach((p, i) => {
			const stary = !boli.has(p.key) && p.spotifyId ? volne.get(p.spotifyId)?.shift() : undefined;
			if (stary) {
				presunute++;
				for (const t of ['polozky', 'rucne', 'pocuvania']) db.prepare(`UPDATE ${t} SET key = ? WHERE key = ?`).run(p.key, stary);
				db.prepare("UPDATE OR IGNORE xp_events SET ciel = ? || substr(ciel, ?) WHERE ciel = ? OR ciel LIKE ? || '#%'").run(p.key, stary.length + 1, stary, stary);
			}
			vloz.run(p.key, i, p.pozicia, p.title, p.artist, p.trvanie ?? null, p.spotifyId ?? null, p.inSpotify ? 1 : 0, p.ytId ?? null, p.zaklad ?? 'none', p.poznamka ?? null, p.lenClen ? 1 : 0, p.piesen ?? null);
		});
		const sparovane = sparuj(db, piesne).length;
		const n = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
		return { spolu: polozky.length, nove: polozky.filter((p) => !boli.has(p.key)).length - presunute, presunute, skryte: n('SELECT count(*) n FROM polozky WHERE aktivna = 0'),
			sparovane, vSpevniku: n('SELECT count(*) n FROM polozky WHERE aktivna = 1 AND song_id IS NOT NULL'), piesni: n('SELECT count(DISTINCT song_id) n FROM polozky WHERE aktivna = 1') };
	});
}

// node scripts/zmensi-db.mjs <database.sqlite>
// Gives a database made before 24. 12. 2026 today's scripts/schema.sql: the words of a song are no longer stored beside
// its text (lyricsOf works them out) and the search index keeps only which song has which word. The old file stays as
// <database>.pred-zmensenim; the new one takes its place only when every row of every table is in it and every word finds
// the same songs. Stop the app first. A database that is already small stays as it is.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { lyricsOf } from '../packages/engine/src/index.js';

export function shrink(file) {
  const old = new DatabaseSync(file, { readOnly: true });
  if (!old.prepare("SELECT 1 FROM pragma_table_info('songs') WHERE name = 'lyrics'").get()) return old.close(), null;
  const wrong = old.prepare('SELECT id, content, lyrics FROM songs').all().filter((s) => lyricsOf(s.content) !== s.lyrics);
  if (wrong.length) throw new Error(`songs whose words do not follow from their text: ${wrong.map((s) => s.id).join(', ')}`);

  const out = `${file}.nova`;
  fs.rmSync(out, { force: true });
  old.exec(`VACUUM INTO '${out.replaceAll("'", "''")}'`);
  const db = new DatabaseSync(out);
  const fts = /CREATE VIRTUAL TABLE songs_fts [^;]*/.exec(fs.readFileSync(path.join(import.meta.dirname, 'schema.sql'), 'utf8'))[0];
  db.exec(`PRAGMA page_size = 512; BEGIN; DROP TABLE songs_fts; ${fts}`);
  const add = db.prepare('INSERT INTO songs_fts (rowid, title, artist, lyrics) VALUES (?, ?, ?, ?)');
  for (const s of db.prepare('SELECT id, title, artist, lyrics FROM songs').all()) add.run(s.id, s.title, s.artist, s.lyrics);
  db.exec("INSERT INTO songs_fts(songs_fts) VALUES ('optimize'); ALTER TABLE songs DROP COLUMN lyrics; COMMIT; VACUUM");

  const tables = old.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'songs_fts%' AND name NOT LIKE 'sqlite_%'").all().map((t) => t.name);
  for (const t of tables) {
    const cols = old.prepare('SELECT name FROM pragma_table_info(?)').all(t).map((c) => `"${c.name}"`).filter((c) => t !== 'songs' || c !== '"lyrics"').join(', ');
    const rows = (d) => JSON.stringify(d.prepare(`SELECT rowid, ${cols} FROM "${t}" ORDER BY rowid`).all());
    if (rows(old) !== rows(db)) throw new Error(`table ${t} is not the same`);
  }
  const words = new Set(old.prepare('SELECT title, artist, lyrics FROM songs').all().flatMap((s) => `${s.title} ${s.artist ?? ''} ${s.lyrics}`.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().split(/[^\p{L}\p{N}]+|[\u19b0-\u19c0\u19c8\u19c9\u1cf2\u1cf3]+/u).filter(Boolean)));
  const find = (d) => { const q = d.prepare('SELECT group_concat(rowid) AS ids FROM (SELECT rowid FROM songs_fts WHERE songs_fts MATCH ? ORDER BY rowid)'); return (w) => q.get(`"${w}"*`).ids; };
  const before = find(old), after = find(db);
  for (const w of words) if (before(w) !== after(w)) throw new Error(`the word ${w} finds other songs`);
  if (db.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok') throw new Error('integrity_check');
  old.close();
  db.close();

  const { mode, uid, gid } = fs.statSync(file);
  fs.chmodSync(out, mode);
  fs.chownSync(out, uid, gid);
  const kept = `${file}.pred-zmensenim`, sizes = [fs.statSync(file).size, fs.statSync(out).size];
  if (fs.existsSync(kept)) throw new Error(`${kept} is already there`);
  fs.linkSync(file, kept);
  fs.renameSync(out, file);
  return { tables: tables.length, words: words.size, before: sizes[0], after: sizes[1] };
}

if (process.argv[1] === import.meta.filename) {
  if (!process.argv[2]) {
    console.error('usage: node scripts/zmensi-db.mjs <database.sqlite>');
    process.exit(1);
  }
  const r = shrink(path.resolve(process.argv[2]));
  console.log(r ? `${r.before} → ${r.after} bytes; ${r.tables} tables the same, ${r.words} words find the same songs` : 'already small');
}

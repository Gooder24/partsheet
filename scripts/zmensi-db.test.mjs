import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { shrink } from './zmensi-db.mjs';

/** A database as it was before: the words beside the text, the index with its own copy of where each word stands. */
function old(t, lyrics) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'partsheet-zmensi-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'a.sqlite'), db = new DatabaseSync(file);
  db.exec(`CREATE TABLE songs (id INTEGER PRIMARY KEY, title TEXT NOT NULL, artist TEXT, content TEXT NOT NULL, lyrics TEXT NOT NULL);
    CREATE VIRTUAL TABLE songs_fts USING fts5(title, artist, lyrics, content='songs', content_rowid='id', tokenize='unicode61 remove_diacritics 2');
    CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT); INSERT INTO users VALUES (1, 'Anna');`);
  db.prepare("INSERT INTO songs VALUES (7, 'Svätý', 'Zbor', 'G   C' || char(10) || 'Svätý je Pán', ?), (9, 'Žalm', NULL, 'Pán je pastier a\u19b0b', 'Pán je pastier a\u19b0b')").run(lyrics);
  db.exec("INSERT INTO songs_fts(songs_fts) VALUES ('rebuild')");
  db.close();
  return file;
}

test('the words go, the songs, the other tables and the search stay, the old file is kept', (t) => {
  const file = old(t, 'Svätý je Pán'), before = fs.readFileSync(file);
  assert.equal(shrink(file).tables, 2);
  const db = new DatabaseSync(file);
  assert.deepEqual(db.prepare('SELECT * FROM songs').all().map((s) => ({ ...s })), [{ id: 7, title: 'Svätý', artist: 'Zbor', content: 'G   C\nSvätý je Pán' }, { id: 9, title: 'Žalm', artist: null, content: 'Pán je pastier a\u19b0b' }]);
  assert.equal(db.prepare('SELECT name FROM users').get().name, 'Anna');
  const find = (q) => db.prepare('SELECT rowid FROM songs_fts WHERE songs_fts MATCH ? ORDER BY rowid').all(q).map((r) => r.rowid);
  assert.deepEqual([find('"pan"*'), find('"zal"*'), find('"zbor"* "svaty"*')], [[7, 9], [9], [7]]);
  // and a song can still be taken out of the index
  db.exec('DELETE FROM songs_fts WHERE rowid = 7');
  assert.deepEqual(find('"pan"*'), [9]);
  db.close();
  assert.ok(before.equals(fs.readFileSync(`${file}.pred-zmensenim`)));
  assert.equal(shrink(file), null);
});

test('words that do not follow from the text stop it and leave the file alone', (t) => {
  const file = old(t, 'niečo iné'), before = fs.readFileSync(file);
  assert.throws(() => shrink(file), /: 7$/);
  assert.ok(before.equals(fs.readFileSync(file)));
});

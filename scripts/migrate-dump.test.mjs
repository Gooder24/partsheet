// Runs the migration the way `pnpm migrate` does, on the sample dump in the old site's format.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { buildSampleDb } from './sample-db.mjs';

test('a song belongs to the account that owned it on the old site', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'partsheet-migrate-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const db = new DatabaseSync(buildSampleDb(path.join(dir, 'out.sqlite')), { readOnly: true });
  t.after(() => db.close());
  const owner = (id) => db.prepare('SELECT s.owner_id, u.name FROM songs s LEFT JOIN users u ON u.id = s.owner_id WHERE s.id = ?').get(id);
  assert.deepEqual({ ...owner(84) }, { owner_id: 3, name: 'Matej Gába' });
  // a username with no account left keeps the song, without an owner
  assert.deepEqual({ ...owner(85) }, { owner_id: null, name: null });
});

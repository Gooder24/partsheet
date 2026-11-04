// Runs the migration the way `pnpm migrate` does, on a tiny dump in the old site's format.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

// a dump in the old site's format; a song's owner is a username there
const DUMP = [
  "INSERT INTO `users` (`id`, `username`, `name`, `password`, `group_id`, `date_created`, `admin`) VALUES",
  "(3, 'arnie', 'Matej Gába', 'x', NULL, '2024-01-01 10:00:00', 0),",
  "(7, 'karel', 'Karol', 'x', NULL, '2024-01-01 10:00:00', 1);",
  "INSERT INTO `categories` (`id`, `name`) VALUES",
  "(1, 'Piesne');",
  "INSERT INTO `songs` (`id`, `title`, `artist`, `category`, `capo`, `capo_alt`, `owner`, `is_public`, `is_nsfw`, `is_fixed`, `tags`, `youtube_link`, `views`, `create_date`, `modified_date`, `content`, `instruments`) VALUES",
  "(84, 'Ruty šuty', NULL, 1, 0, NULL, 'arnie', 1, 0, 1, '', NULL, 0, '2024-01-01 10:00:00', NULL, 'C G\\nRuty šuty', ''),",
  "(85, 'Bez účtu', 'Niekto', 1, 0, NULL, 'zmazany', 1, 0, 1, '', NULL, 0, '2024-01-01 10:00:00', NULL, 'Am\\nTra la', '');",
].join('\n') + '\n';

function migrate() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'partsheet-migrate-'));
  fs.writeFileSync(path.join(dir, 'dump.sql'), DUMP);
  try {
    execFileSync(process.execPath, [path.join(import.meta.dirname, 'migrate-dump.mjs'), path.join(dir, 'dump.sql'), path.join(dir, 'out.sqlite')], { stdio: 'pipe' });
  } catch (e) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw e;
  }
  return { db: new DatabaseSync(path.join(dir, 'out.sqlite'), { readOnly: true }), dir };
}

test('a song belongs to the account that owned it on the old site', (t) => {
  const { db, dir } = migrate();
  t.after(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const owner = (id) => db.prepare('SELECT s.owner_id, u.name FROM songs s LEFT JOIN users u ON u.id = s.owner_id WHERE s.id = ?').get(id);
  assert.deepEqual({ ...owner(84) }, { owner_id: 3, name: 'Matej Gába' });
  // a username with no account left keeps the song, without an owner
  assert.deepEqual({ ...owner(85) }, { owner_id: null, name: null });
});

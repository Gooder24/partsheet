// node scripts/sample-db.mjs <out.sqlite>
// Builds a database from the sample dump (fixtures/sample-dump.mjs) through the real migration, for tests and CI.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SAMPLE_DUMP } from './fixtures/sample-dump.mjs';

export function buildSampleDb(out) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'partsheet-sample-'));
  try {
    fs.writeFileSync(path.join(dir, 'dump.sql'), SAMPLE_DUMP);
    execFileSync(process.execPath, [path.join(import.meta.dirname, 'migrate-dump.mjs'), path.join(dir, 'dump.sql'), out], { stdio: 'pipe' });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  return out;
}

if (process.argv[1] === import.meta.filename) {
  const out = process.argv[2];
  if (!out) {
    console.error('usage: node scripts/sample-db.mjs <out.sqlite>');
    process.exit(1);
  }
  console.log(buildSampleDb(path.resolve(out)));
}

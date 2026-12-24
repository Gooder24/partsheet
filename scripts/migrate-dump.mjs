// node scripts/migrate-dump.mjs <dump.sql> [out.sqlite]
// Builds the Partsheet database from a dump of the old MySQL site (build-db.mjs). Safe to rerun: it always writes a fresh file.
import fs from 'node:fs';
import path from 'node:path';
import { parseDump } from './mysql-dump.mjs';
import { buildDatabase } from './build-db.mjs';

const [dumpPath, outArg] = process.argv.slice(2);
if (!dumpPath) {
  console.error('usage: node scripts/migrate-dump.mjs <dump.sql> [out.sqlite]');
  process.exit(1);
}
buildDatabase(parseDump(fs.readFileSync(dumpPath, 'utf8')), path.resolve(outArg ?? path.join(import.meta.dirname, '..', 'data', 'partsheet.sqlite')));

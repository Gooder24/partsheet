import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';

// data/partsheet.sqlite from scripts/migrate-dump.mjs. The app reads through `db`; a saved song is written by
// lib/server/edit.ts through a connection of its own.
export const dbFile = process.env.PARTSHEET_DB ?? path.resolve(process.cwd(), '../../data/partsheet.sqlite');
export const db = new DatabaseSync(dbFile, { readOnly: true });

export type Row = Record<string, string | number | null>;
export const all = <T = Row>(sql: string, ...args: (string | number | null)[]) => db.prepare(sql).all(...args) as T[];
export const one = <T = Row>(sql: string, ...args: (string | number | null)[]) => db.prepare(sql).get(...args) as T | undefined;

# Partsheet

The songbook of Zbor Mustangy in four modes: **Texty** (lyrics), **Akordy** (chords), **Noty** (sheet music)
and **Spevníky** (songbooks). A rebuild of Songbook Manager on SvelteKit and SQLite.

- `apps/web`: the SvelteKit app, one URL prefix per mode (`/lyrics`, `/chords`, `/notes`, `/manager`).
- `packages/engine`: chord detection, transposition and lyrics extraction, shared by server, client and migration.
- `scripts/migrate-dump.mjs`: turns a MySQL dump of the old site into `data/partsheet.sqlite`.
- `docs/DESIGN.md`: the design contract (tokens, components, the main → Partsheet map, data fixes).

## Run it

```sh
pnpm install
node scripts/migrate-dump.mjs path/to/songbook.sql   # writes data/partsheet.sqlite
pnpm --filter web dev
```

`data/` is ignored by git: the dump and the database contain password hashes.

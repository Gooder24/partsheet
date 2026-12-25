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

For a server build, pass the public origin: adapter-node 6 bakes it in at build time and, without it,
treats every request as https.

```sh
ORIGIN=https://example.org pnpm --filter web build
PARTSHEET_DB=/path/to/partsheet.sqlite PORT=3000 node apps/web/build
```

## Three sites, one code

`VITE_WEB` at build time picks the site; `apps/web/src/lib/web.ts` holds everything they differ in, and the import, the
check of imported songs and the songbooks are the same on all three. Each has a database of its own and lists only the
songbooks its songs are in.

| `VITE_WEB` | site | on hp | what differs |
| --- | --- | --- | --- |
| none | partsheet.dvoriste.xyz | `~/partsheet`, unit `partsheet-demo` | Christian songs, Masses |
| `general` | general.dvoriste.xyz | `~/general`, `general-web` | no catalogue at `/zoznam`, no Masses |
| `parodie` | parodie.dvoriste.xyz | `~/dvoriste-parodie`, `dvoriste-parodie` | a visitor reads words only, chords are for someone signed in; no Masses |

The units set `SPEVNIK_CATEGORY` (the category of a new song) and `PARTSHEET_AUDIO_URL` (the service on asus that reads
recordings, links and photos: without it the import takes only text).

`data/` is ignored by git: the dump and the database contain password hashes.

## CI and landing a PR

CI (`.github/workflows/ci.yml`) runs on every pull request and push to `main`: `pnpm test` (engine, web and
migration), `pnpm check`, then it builds the app on a database made from a small sample dump
(`scripts/sample-db.mjs`, no real accounts) and `pnpm smoke` checks that every mode of the built server answers, for each
of the three sites.

Land a PR with `scripts/land.sh <number>`. It merges only when CI passed on the PR's current head and the head is
up to date with `main`. Nothing on GitHub enforces that, so do not use the merge button.

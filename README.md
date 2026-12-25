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

`VITE_WEB=general` at build time makes general.dvoriste.xyz, the same app for all songs that are not Christian or
parodies: no catalogue at `/zoznam`, no Masses (`apps/web/src/lib/web.ts`). It runs on hp in `~/general` as
`general-web`, with a database of its own and `SPEVNIK_CATEGORY=Slovenské`:

```sh
VITE_WEB=general ORIGIN=https://general.dvoriste.xyz pnpm --filter web build
rsync -a --delete apps/web/build/ hp:general/apps/web/build/ && ssh hp systemctl --user restart general-web
```

`data/` is ignored by git: the dump and the database contain password hashes.

## CI and landing a PR

CI (`.github/workflows/ci.yml`) runs on every pull request and push to `main`: `pnpm test` (engine, web and
migration), `pnpm check`, then it builds the app on a database made from a small sample dump
(`scripts/sample-db.mjs`, no real accounts) and `pnpm smoke` checks that every mode of the built server answers.

Land a PR with `scripts/land.sh <number>`. It merges only when CI passed on the PR's current head and the head is
up to date with `main`. Nothing on GitHub enforces that, so do not use the merge button.

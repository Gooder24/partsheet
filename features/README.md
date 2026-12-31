# features/

What Karchi does in Partsheet and what he sees, each with a check that does it in a browser. `node features/run.ts`
starts the built app (`pnpm build` first) on the sample database with a signed-in user, runs every
`*.spec.ts` here and exits non-zero when one fails. `node features/run.ts import` runs one. A spec that posts a form
(import, kde, kontrola, mazanie, premietanie, priprava, program, slovo, spolocenstva, ucet, zoznam) needs a build without `ORIGIN`: one built for partsheet.dvoriste.xyz turns down forms from 127.0.0.1. Screenshots go to
`overenie/features/` (not in git). CI runs it on GitHub's machines, offline and the rest side by side.

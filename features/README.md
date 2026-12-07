# features/

What Karchi does in Partsheet and what he sees, each with a check that does it in a browser. `node features/run.ts`
starts the built app (`pnpm build` first) on the sample database with a signed-in user, runs every
`*.spec.ts` here and exits non-zero when one fails. `node features/run.ts import` runs one. Screenshots go to
`overenie/features/` (not in git). CI runs it after the smoke test, on Karchi's machines (Chromium in /usr/bin).

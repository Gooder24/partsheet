#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p overenie/2026-11-05
pnpm test > overenie/2026-11-05/tests.log 2>&1
pnpm --filter web check > overenie/2026-11-05/types.log 2>&1
node overenie/run.mjs

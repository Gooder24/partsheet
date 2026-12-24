#!/bin/sh
# scripts/land.sh <pr>: merges a pull request only when CI passed on its current head and that head already
# contains the base branch, so what lands on main is exactly what CI tested. Nothing on GitHub enforces this here,
# so land every PR through this script, never with the merge button.
set -eu
pr=${1:?usage: scripts/land.sh <pr number>}
cd "$(dirname "$0")/.."
repo=$(gh repo view --json nameWithOwner -q .nameWithOwner)
read -r state draft head base <<EOF
$(gh pr view "$pr" -R "$repo" --json state,isDraft,headRefOid,baseRefName -q '"\(.state) \(.isDraft) \(.headRefOid) \(.baseRefName)"')
EOF
[ "$state" = OPEN ] || { echo "PR #$pr is $state, nothing to land"; exit 1; }
[ "$draft" = false ] || { echo "PR #$pr is a draft"; exit 1; }
behind=$(gh api "repos/$repo/compare/$base...$head" -q .behind_by)
[ "$behind" = 0 ] || { echo "PR #$pr is $behind commit(s) behind $base: run 'gh pr update-branch $pr -R $repo', then land again after CI"; exit 1; }

echo "Waiting for CI on $head"
gh pr checks "$pr" -R "$repo" --watch --fail-fast --interval 15 || { echo "CI did not pass on PR #$pr, not landing"; exit 1; }
# GitHub adds `verify` only when the parts before it are done, so the watch can end a moment before it is there.
for _ in $(seq 24); do
	verify=$(gh api "repos/$repo/commits/$head/check-runs" -q '[.check_runs[] | select(.name == "verify")][0].conclusion')
	[ -z "$verify" ] || break
	sleep 5
done
[ "$verify" = success ] || { echo "the CI job 'verify' has not passed on $head (got: ${verify:-no run}), not landing"; exit 1; }

# --match-head-commit: if anyone pushed while we waited, GitHub refuses instead of merging untested code
gh pr merge "$pr" -R "$repo" --merge --match-head-commit "$head"
echo "Landed PR #$pr ($head)"

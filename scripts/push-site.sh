#!/usr/bin/env bash
# Commits whatever changed in the gh-pages worktree at $RUNNER_TEMP/pages and pushes it, retrying after a rebase when another job pushed first.
# Each job writes its own folder only, so a rebase never conflicts.
set -euo pipefail
message="$1"
cd "$RUNNER_TEMP/pages"
git add -A
if git diff --cached --quiet; then
  echo "Nothing changed."
  exit 0
fi
git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
git commit -m "$message"
for attempt in 1 2 3 4 5; do
  if git push origin gh-pages; then
    exit 0
  fi
  git fetch origin gh-pages
  git rebase FETCH_HEAD
done
echo "Could not push gh-pages." >&2
exit 1

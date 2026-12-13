#!/bin/bash
# Every check, then fast-forward main and push (main deploys to production). Needs `npm run db:local` running.
set -euo pipefail
cd "$(dirname "$0")/.."
branch=$(git branch --show-current)
[ "$branch" != main ] || { echo "Run from the feature branch"; exit 1; }
[ -z "$(git status --porcelain)" ] || { echo "Commit first"; exit 1; }
git fetch -q origin
git merge-base --is-ancestor origin/main HEAD || { echo "Merge origin/main first"; exit 1; }
npm run -s typecheck
npm run -s lint
npm test
npm run test:e2e
git push origin "HEAD:main"
git branch -f main HEAD

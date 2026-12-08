#!/bin/sh
# Example Git pre-commit hook: lint only the staged text files.
# Install: cp ci/pre-commit.sh .git/hooks/pre-commit && chmod +x .git/hooks/pre-commit
# Set PQ_CLAIMS_LINT to the built CLI, e.g. PQ_CLAIMS_LINT="node /path/to/pq-claims-lint/dist/bin.js".
set -eu
: "${PQ_CLAIMS_LINT:=pq-claims-lint}"
files=$(git diff --cached --name-only --diff-filter=ACM)
[ -z "$files" ] && exit 0
# shellcheck disable=SC2086
exec $PQ_CLAIMS_LINT $files

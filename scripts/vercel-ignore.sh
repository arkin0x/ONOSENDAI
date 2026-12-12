#!/bin/bash
# Vercel "Ignored Build Step" (vercel.json ignoreCommand), to keep build
# minutes down (owner, 2026-12-07: the Pro plan's build spend was nearly used
# up with 23 days of the cycle left).
#
# Vercel's convention: exit 0 skips the build, exit 1 builds.
#
# | Deploy | Builds when |
# |---|---|
# | Production (v2) | this commit is still the head of v2, so a run of merges builds only the newest |
# | Preview (any branch) | the commit message says [preview] |
#
# Anything unexpected (no network, unknown env) builds, so a release is never
# lost to this script.

if [ "$VERCEL_ENV" = "production" ]; then
  head=$(git ls-remote https://github.com/arkin0x/ONOSENDAI.git refs/heads/v2 2>/dev/null | cut -f1)
  if [ -n "$head" ] && [ -n "$VERCEL_GIT_COMMIT_SHA" ] && [ "$head" != "$VERCEL_GIT_COMMIT_SHA" ]; then
    echo "Skipping: v2 has moved on to $head; that commit builds instead."
    exit 0
  fi
  echo "Building production."
  exit 1
fi

if [ "$VERCEL_ENV" = "preview" ]; then
  case "$VERCEL_GIT_COMMIT_MESSAGE" in
    *"[preview]"*) echo "Building the preview asked for with [preview]."; exit 1 ;;
  esac
  echo "Skipping preview: add [preview] to a commit message to build one."
  exit 0
fi

exit 1

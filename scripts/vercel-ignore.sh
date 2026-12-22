#!/bin/bash
# Vercel "Ignored Build Step" (vercel.json ignoreCommand), to keep build
# minutes down (owner, 2026-12-07: the Pro plan's build spend was nearly used
# up with 23 days of the cycle left).
#
# Vercel's convention: exit 0 skips the build, exit 1 builds.
#
# | Deploy | Builds when |
# |---|---|
# | Production (v2) | this commit is still the head of v2, so a run of merges builds only the newest, and something since the live build can reach the site |
# | Preview (any branch) | the commit message says [preview] |
#
# Anything unexpected (no network, unknown env) builds, so a release is never
# lost to this script.
#
# What the site already has is asked of the site: /version.json names the commit
# it was built from (vite.config.ts versionFile). Every commit after that one is
# looked at, not only the newest: a merge of tests alone must still build when it
# follows an app change whose own build was superseded, failed or is not live yet.
# VERCEL_GIT_PREVIOUS_SHA (documented as the branch's last successful deployment,
# empty on its first) is not used: a deployment can succeed and not be the one
# that is live, and what the site itself says can be checked by anyone.
#
# To build anyway: push an empty commit, or Redeploy in Vercel's dashboard with
# "Use project's Ignore Build Step" unticked.

# Does this path stay out of the built site? A short list on purpose: anything
# not named here builds. `tsc` does read the tests during a build, so a type
# error in one fails the next build that runs; the suite on GitHub checks that
# on every pull request. src/lib/__tests__/vercelIgnore.test.ts holds the app
# to importing nothing from these.
stays_out() {
  case "$1" in
    scripts/vercel-ignore.sh) return 1 ;;
    .github/*|.scratch/*|README.md) return 0 ;;
    scripts/*) return 0 ;;
    src/test/*|src/__tests__/*|src/*/__tests__/*) return 0 ;;
  esac
  return 1
}

# True only when every commit after the live build is known and none can reach the site.
nothing_new() {
  local repo=https://github.com/arkin0x/ONOSENDAI.git live files path
  live=$(curl -sfL --max-time 20 https://www.onosendai.tech/version.json | grep -oE '"build": *"[0-9a-f]{40}"' | grep -oE '[0-9a-f]{40}')
  [ -n "$live" ] || { echo "The live site did not say which commit it is."; return 1; }
  [ "$(git rev-parse HEAD)" = "$VERCEL_GIT_COMMIT_SHA" ] || { echo "The checkout is not the commit being built."; return 1; }
  [ "$live" != "$VERCEL_GIT_COMMIT_SHA" ] || { echo "This commit is live already, so this is a redeploy."; return 1; }
  # Vercel clones only the last ten commits.
  if ! git merge-base --is-ancestor "$live" HEAD 2>/dev/null; then
    timeout 90 git fetch -q --depth=100 "$repo" refs/heads/v2 2>/dev/null
    git merge-base --is-ancestor "$live" HEAD 2>/dev/null || { echo "The live build, $live, is not in the last 100 commits."; return 1; }
  fi
  # An empty commit is somebody asking for a build.
  [ -n "$(git log -1 -m --name-only --no-renames --format= HEAD)" ] || { echo "The newest commit changes no file."; return 1; }
  files=$(git log -m --name-only --no-renames --format= "$live..HEAD") && [ -n "$files" ] || { echo "Could not list what changed since $live."; return 1; }
  while IFS= read -r path; do
    [ -z "$path" ] || stays_out "$path" || { echo "Changed since the live build, $live: $path"; return 1; }
  done <<< "$files"
  echo "Skipping: since the live build, $live, only tests, .github, notes or scripts changed."
}

if [ "$VERCEL_ENV" = "production" ]; then
  head=$(git ls-remote https://github.com/arkin0x/ONOSENDAI.git refs/heads/v2 2>/dev/null | cut -f1)
  if [ -n "$head" ] && [ -n "$VERCEL_GIT_COMMIT_SHA" ] && [ "$head" != "$VERCEL_GIT_COMMIT_SHA" ]; then
    echo "Skipping: v2 has moved on to $head; that commit builds instead."
    exit 0
  fi
  if [ -n "$head" ] && [ -n "$VERCEL_GIT_COMMIT_SHA" ] && nothing_new; then exit 0; fi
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

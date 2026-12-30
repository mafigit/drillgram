#!/usr/bin/env bash
# Puts the unsigned iPad and iPhone app up (.github/workflows/apple.yml, after build-app.sh):
# `publish-app.sh <folder>` with its Drillgram.ipa and app.json. All versions are files of one release,
# `app`, beside `apps.json`, the source the installers read (src/app-source.ts); it is never the
# latest release, whose address finds the Helm chart. The app's file goes up before the source that
# offers it, and an older one goes after: at no time is a file offered that is not there.
# The same source goes on the branch `app-source`: Sidelight takes a link to github.com for a repository
# or an .ipa, never for a source, so it reads the branch through raw.githubusercontent.com.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
built=$1
room=$(mktemp -d)
trap 'rm -rf "$room"' EXIT
tag=app

if ! assets=$(gh release view "$tag" --json assets --jq '.assets[].name' 2>"$room/said"); then
  # Any other answer is no reason to make it anew.
  grep -q 'release not found' "$room/said" || { cat "$room/said" >&2; exit 1; }
  # On main as it is now: GitHub refuses a run a tag on a commit with other workflows than main's (403).
  gh release create "$tag" --latest=false --target main --title 'Drillgram for iPad and iPhone' --notes-file "$here/app-notes.md"
  assets=
fi

old=
if grep -qx apps.json <<<"$assets"; then
  old="$room/old.json"
  gh release download "$tag" --pattern apps.json --output "$old"
fi

# Prints the name of the file to put up; nothing when that version is out already, or older than all kept.
name=$(node "$here/src/app-source.ts" "$built" "$room/apps.json" ${old:+"$old"})
if [ -n "$name" ]; then
  cp "$built/Drillgram.ipa" "$room/$name"
  gh release upload "$tag" "$room/$name" --clobber
  gh release upload "$tag" "$room/apps.json" --clobber
  echo "$name is out: $GITHUB_SERVER_URL/$GITHUB_REPOSITORY/releases/download/$tag/apps.json"
else
  cp "$old" "$room/apps.json"
  echo "This version is out already, or older than those that are."
fi

# The branch was made once by hand. Asked each time, so that a run started again mends what one before it left.
branch=app-source
there="repos/$GITHUB_REPOSITORY/contents/apps.json"
was=$(gh api "$there?ref=$branch" --jq .sha)
if [ "$was" != "$(git hash-object "$room/apps.json")" ]; then
  gh api --method PUT "$there" --silent -f branch="$branch" -f sha="$was" \
    -f message="The source of the app as of $GITHUB_SHA" -f content="$(base64 <"$room/apps.json" | tr -d '\n')"
  echo "The branch $branch offers the same."
fi

while read -r asset; do
  case "$asset" in
    *.ipa) grep -qF "/$asset\"" "$room/apps.json" || gh release delete-asset "$tag" "$asset" --yes ;;
  esac
done <<<"$assets"

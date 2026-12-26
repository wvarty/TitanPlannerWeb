#!/usr/bin/env bash
# Release notes for the releases ci.yml publishes, measured from the last
# TitanGCS-* release. Titan Planner's .github/scripts/release-notes.sh,
# without its upstream section: this repository has no upstream it merges.
#
#   release-notes.sh <dev|main> [notes.md] [ChangeLog.txt]
#
#   dev    what this build has that the newest release doesn't, so the notes
#          read as the next release's would. That release need not be an
#          ancestor: main can carry commits dev lacks, such as README edits
#          made on GitHub.
#   main   since the newest TitanGCS-* tag that is an ancestor of HEAD,
#          skipping a tag on HEAD itself (a re-run of a released commit)
#
# notes.md is the GitHub release body; ChangeLog.txt is the plain-text copy the
# in-app updater reads (packages/core/src/updates/release.ts parseChangeLog).
# With no output files the Markdown is printed, so a local run previews the
# notes. Needs the full commit graph and the tags.
set -euo pipefail

channel=${1:?usage: release-notes.sh <dev|main> [notes.md] [ChangeLog.txt]}
md_out=${2:-}
txt_out=${3:-}
repo_url=${REPO_URL:-${GITHUB_SERVER_URL:-https://github.com}/${GITHUB_REPOSITORY:-wvarty/TitanPlannerWeb}}
title=${RELEASE_TITLE:-}
max=150

head=$(git rev-parse HEAD)
base=
since_md=
since_txt=

# every release's tag, the newest first
releases() {
  git tag -l 'TitanGCS-*' --sort=-v:refname
  git tag -l 'TitanPlannerWeb-*' --sort=-v:refname # their name until 0.4.0
}

# since <tag>: measure from that release
since() {
  base=$(git rev-parse "$1^{commit}")
  since_md="[${1/-/ }]($repo_url/releases/tag/$1)"
  since_txt=${1/-/ }
}

case $channel in
  dev)
    tag=$(releases | head -n 1)
    [ -z "$tag" ] || since "$tag"
    ;;
  main)
    for tag in $(releases); do
      commit=$(git rev-parse "$tag^{commit}")
      if [ "$commit" != "$head" ] && git merge-base --is-ancestor "$commit" "$head"; then
        since "$tag"
        break
      fi
    done
    ;;
  *)
    echo "unknown channel: $channel" >&2
    exit 2
    ;;
esac

range=("$head")
[ -n "$base" ] && range+=("^$base")
# "<sha>\t<subject>" per commit, oldest first
commits=()
# a loop, not mapfile: macOS's bash 3.2 has none, and a local preview runs there
while IFS= read -r line; do commits+=("$line"); done < <(git log --no-merges --reverse --format='%H%x09%s' "${range[@]}")

# list <md|txt> <entries...>: one bullet per commit, capped at $max
list() {
  local format=$1 n=0 entry sha bullet=-
  shift
  [ "$format" = md ] || bullet='*'
  for entry in "$@"; do
    if [ $((n++)) -eq $max ]; then
      printf -- '%s ...and %d more, see the full diff\n' "$bullet" $(($# - max))
      break
    fi
    sha=${entry%%$'\t'*}
    if [ "$format" = md ]; then
      printf -- '- %s ([%s](%s/commit/%s))\n' "${entry#*$'\t'}" "${sha:0:7}" "$repo_url" "$sha"
    else
      printf -- '* %s (%s)\n' "${entry#*$'\t'}" "${sha:0:7}"
    fi
  done
}

# Commit subjects are not Markdown: keep List<T> and *.param literal
md_escape() { sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g' -e 's/\*/\\*/g'; }

if [ -z "$base" ]; then
  intro_md="First release."
  intro_txt=$intro_md
elif [ ${#commits[@]} -eq 0 ]; then
  intro_md="No new commits since $since_md."
  intro_txt="No new commits since $since_txt."
else
  intro_md="Changes since $since_md."
  intro_txt="Changes since $since_txt."
fi

if [ -n "$md_out" ]; then exec 3>"$md_out"; else exec 3>&1; fi
{
  echo "$intro_md"
  if [ ${#commits[@]} -gt 0 ]; then
    printf '\n### Titan GCS\n\n'
    list md "${commits[@]}" | md_escape
  fi
  if [ -n "$base" ] && [ "$base" != "$head" ]; then
    printf '\n**Full diff:** [`%s...%s`](%s/compare/%s...%s)\n' "${base:0:7}" "${head:0:7}" "$repo_url" "$base" "$head"
  fi
} >&3

[ -n "$txt_out" ] || exit 0
{
  [ -n "$title" ] && printf '%s\n\n' "$title"
  echo "$intro_txt"
  if [ ${#commits[@]} -gt 0 ]; then
    printf '\nTitan GCS\n'
    list txt "${commits[@]}"
  fi
  if [ -n "$base" ] && [ "$base" != "$head" ]; then
    printf '\nFull diff: %s/compare/%s...%s\n' "$repo_url" "$base" "$head"
  fi
} >"$txt_out"

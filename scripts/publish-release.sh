#!/usr/bin/env bash
# Publish the converted avatars as a GitHub release.
#
#   scripts/publish-release.sh --dry-run     check everything, print what it would do;
#                                            exits 1 when a check failed
#   scripts/publish-release.sh               create the release as a draft
#   scripts/publish-release.sh --publish     create it published (not a draft)
#
# Options:
#   --notes-file <file>  release notes from this file instead of CHANGELOG.md's
#                        "## [<version>]" section
#   --repo <owner/name>  default: ch-bas/rocketbox-threejs
#   --files-only         a release of the avatar files without a new npm package:
#                        src/package.json may carry another version
#
# The avatars can't be built in CI (Blender, 11 GB of sources), so this runs
# locally after:
#
#   npm run build                    # out/<Name>.<level>.glb, out/report.json
#   node pipeline/build-anims.mjs    # out/animations/: the two clip sets
#   npm run package                  # out/release/: the zips and index.json
#
# It runs scripts/check-release.mjs (the versions in package.json,
# src/package.json and the lockfile, the changelog heading and its links, the
# tag, the version the examples pin: the npm package version must be the
# release version, unless --files-only), and checks out/release/index.json
# against the files (every archive's size and sha256, the animations archive
# included, the version against package.json, the avatars against
# out/report.json; a release without levels or avatars is refused), then runs
# `gh release create v<version>` with every zip, index.json and report.json,
# on the commit at HEAD, which must be on origin.
# The Pages workflow deploys from the latest published release; run it by hand
# after publishing (gh workflow run pages.yml).

set -euo pipefail

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
RELEASE_DIR=out/release
INDEX=$RELEASE_DIR/index.json
REPORT=out/report.json
REPO=ch-bas/rocketbox-threejs
DRY_RUN=false
DRAFT=true
NOTES_FILE=
FILES_ONLY=false

usage() { sed -n '2,34p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; }

while (($#)); do
  case "$1" in
    --dry-run) DRY_RUN=true ;;
    --publish) DRAFT=false ;;
    --draft) DRAFT=true ;;
    --files-only) FILES_ONLY=true ;;
    --notes-file)
      NOTES_FILE=${2:?--notes-file needs a file}
      shift
      ;;
    --repo)
      REPO=${2:?--repo needs owner/name}
      shift
      ;;
    -h | --help)
      usage
      exit 0
      ;;
    *)
      echo "unknown option: $1 (see --help)" >&2
      exit 2
      ;;
  esac
  shift
done

# --notes-file is relative to where the script was started; the checks run from the root.
if [[ -n "$NOTES_FILE" && "$NOTES_FILE" != /* ]]; then NOTES_FILE="$PWD/$NOTES_FILE"; fi

errors=0
fail() {
  echo "  FAIL  $*" >&2
  errors=$((errors + 1))
}
ok() { echo "  ok    $*"; }
warn() { echo "  warn  $*" >&2; }

for tool in jq git node; do
  command -v "$tool" > /dev/null || {
    echo "needs $tool" >&2
    exit 1
  }
done
if command -v sha256sum > /dev/null; then
  sha256() { sha256sum "$1" | cut -d' ' -f1; }
else
  sha256() { shasum -a 256 "$1" | cut -d' ' -f1; }
fi
size() { wc -c < "$1" | tr -d ' '; }

cd "$ROOT"
[[ -f "$INDEX" ]] || {
  echo "no out/release/index.json: run npm run package first" >&2
  exit 1
}
[[ -f "$REPORT" ]] || {
  echo "no out/report.json: run npm run build first" >&2
  exit 1
}

version=$(jq -r .version "$INDEX")
tag="v$version"
echo "Release $tag ($REPO)"

echo "Version"
pkg_version=$(jq -r .version package.json)
if [[ "$version" == "$pkg_version" ]]; then ok "index.json $version = package.json"; else fail "index.json says $version, package.json $pkg_version"; fi

# The versions, the changelog, the tag and the examples: scripts/check-release.mjs,
# the check the Release check workflow repeats on the pushed tag. The npm
# package version must be the release version unless --files-only says that
# this release has no npm package.
echo "Versions, changelog and examples"
release_args=(--root "$ROOT" --tag "$tag" --lines)
$FILES_ONLY && release_args+=(--files-only)
release_lines=$(node "$ROOT/scripts/check-release.mjs" "${release_args[@]}") && release_status=0 || release_status=$?
release_failed=$(grep -c '^  FAIL  ' <<< "$release_lines" || true)
grep -v '^  FAIL  ' <<< "$release_lines" || true
grep '^  FAIL  ' <<< "$release_lines" >&2 || true
errors=$((errors + release_failed))
# No lines at all, or a failure without a FAIL line, means the check itself did not run.
if [[ -z "$release_lines" ]] || ((release_status != 0 && release_failed == 0)); then fail "scripts/check-release.mjs did not run (exit $release_status)"; fi

echo "Archives"
files=()
levels=$(jq -r '.levels // {} | keys[]' "$INDEX")
[[ -n "$levels" ]] || fail "index.json lists no levels"
for part in $levels thumbs animations; do
  file=$(jq -r --arg p "$part" '.archives[$p].file // empty' "$INDEX")
  if [[ -z "$file" ]]; then
    fail "index.json lists no archive for $part"
    continue
  fi
  path="$RELEASE_DIR/$file"
  if [[ ! -f "$path" ]]; then
    fail "$file is missing"
    continue
  fi
  want_bytes=$(jq -r --arg p "$part" '.archives[$p].bytes' "$INDEX")
  want_sha=$(jq -r --arg p "$part" '.archives[$p].sha256' "$INDEX")
  got_bytes=$(size "$path")
  if [[ "$got_bytes" != "$want_bytes" ]]; then
    fail "$file is $got_bytes bytes, index.json says $want_bytes"
    continue
  fi
  if [[ "$(sha256 "$path")" != "$want_sha" ]]; then
    fail "$file: sha256 differs from index.json"
    continue
  fi
  entries=$(jq -r --arg p "$part" '.archives[$p].entries' "$INDEX")
  ok "$file  $((got_bytes / 1048576)) MB, $entries files, sha256 matches"
  files+=("$path")
done
for extra in "$RELEASE_DIR"/*.zip; do
  name=$(basename "$extra")
  jq -e --arg f "$name" '[.archives[].file] | index($f)' "$INDEX" > /dev/null || warn "$name is not in index.json and is not uploaded"
done

echo "Animations"
clips=$(jq '.animations.clips // [] | length' "$INDEX")
clip_files=$(jq -r '.animations.files // [] | map(.file) | join(", ")' "$INDEX")
if ((clips > 0)); then ok "$clips clips per skeleton in $(jq -r '.animations.archive' "$INDEX") ($clip_files)"; else fail "index.json lists no animations: run node pipeline/build-anims.mjs, then npm run package"; fi

echo "Avatars"
avatars=$(jq '.avatars | length' "$INDEX")
report_avatars=$(jq '.avatars | length' "$REPORT")
failed=$(jq '.failed | length' "$REPORT")
if ((avatars == 0)); then
  fail "index.json lists no avatars: run npm run build, then npm run package"
elif [[ "$avatars" == "$report_avatars" ]]; then
  ok "$avatars avatars in index.json and report.json"
else
  fail "index.json has $avatars avatars, report.json $report_avatars"
fi
if [[ "$failed" == 0 ]]; then ok "no failed builds in report.json"; else warn "report.json lists $failed failed avatars"; fi
for part in $levels; do
  entries=$(jq -r --arg p "$part" '.archives[$p].entries' "$INDEX")
  [[ "$entries" == "$avatars" ]] || fail "rocketbox-threejs-$part.zip holds $entries avatars, not $avatars"
done
# report.json must be the build the zips were packed from: same files, same sizes.
stale=$(jq -n --slurpfile i "$INDEX" --slurpfile r "$REPORT" '
  ($r[0].avatars | map({key: .name, value: .lods}) | from_entries) as $rep
  | [$i[0].avatars[] as $a | $a.levels | to_entries[]
     | select(($rep[$a.id][.key].bytes // -1) != .value.bytes) | "\($a.id).\(.key)"]
  | length')
if [[ "$stale" == 0 ]]; then ok "report.json matches index.json file by file"; else fail "report.json differs from index.json for $stale files: run npm run package again"; fi
# A stale avatar's files are from an earlier build: its last rebuild failed.
stale_avatars=$(jq -r '.stale // [] | map(.name) | join(", ")' "$REPORT")
if [[ -z "$stale_avatars" ]]; then ok "no stale avatars in report.json"; else fail "report.json lists stale avatars (rebuild them, then npm run package): $stale_avatars"; fi
files+=("$INDEX" "$REPORT")

echo "Notes"
notes=$(mktemp)
trap 'rm -f "$notes"' EXIT
if [[ -n "$NOTES_FILE" ]]; then
  if [[ -f "$NOTES_FILE" ]]; then
    cp "$NOTES_FILE" "$notes"
    ok "from $NOTES_FILE"
  else
    fail "no file $NOTES_FILE"
  fi
else
  # The lines between "## [<version>]" and the next "## [" heading or link list.
  awk -v v="$version" '
    index($0, "## [" v "]") == 1 { on = 1; next }
    on && (/^## \[/ || /^\[[^]]+\]: /) { exit }
    on { print }
  ' CHANGELOG.md | sed -e '/./,$!d' > "$notes"
  if [[ -s "$notes" ]]; then
    ok "CHANGELOG.md section [$version], $(wc -l < "$notes" | tr -d ' ') lines"
  else
    fail "CHANGELOG.md has no \"## [$version]\" section: add one, or pass --notes-file"
  fi
fi

echo "Git"
sha=$(git rev-parse HEAD)
branch=$(git rev-parse --abbrev-ref HEAD)
if [[ "$branch" == main ]]; then ok "on main"; else warn "on $branch, not main"; fi
if [[ -z "$(git status --porcelain --untracked-files=no)" ]]; then ok "no uncommitted changes"; else warn "uncommitted changes (the release points at HEAD, $sha)"; fi
if git fetch --quiet origin 2> /dev/null && [[ -n "$(git branch -r --contains "$sha" 2> /dev/null)" ]]; then
  ok "HEAD $(git rev-parse --short HEAD) is on origin"
else
  fail "HEAD $sha is not on origin: push it first"
fi
# An answer from origin is needed: a failed request is not "the tag is free".
if ! remote_tag=$(git ls-remote --tags origin "refs/tags/$tag" 2> /dev/null); then
  fail "could not ask origin for tag $tag (git ls-remote failed)"
elif [[ -n "$remote_tag" ]]; then
  fail "tag $tag already exists on origin"
else
  ok "tag $tag is free"
fi

if command -v gh > /dev/null; then
  # Only gh's "release not found" means there is none: any other error (not
  # signed in, no network, a wrong --repo) leaves the question open.
  if gh_answer=$(gh release view "$tag" --repo "$REPO" 2>&1 > /dev/null); then
    fail "release $tag already exists (a draft counts too)"
  elif grep -qi 'release not found' <<< "$gh_answer"; then
    ok "no release $tag yet"
  else
    fail "could not ask GitHub for release $tag: $(head -n 1 <<< "$gh_answer")"
  fi
elif $DRY_RUN; then
  warn "no GitHub CLI (gh): not checked whether release $tag exists"
else
  fail "needs the GitHub CLI (gh)"
fi

total=0
for f in "${files[@]}"; do total=$((total + $(size "$f"))); done

cmd=(gh release create "$tag" --repo "$REPO" --target "$sha" --title "rocketbox-threejs $tag" --notes-file "$notes")
$DRAFT && cmd+=(--draft)
cmd+=("${files[@]}")

echo
if ((errors)); then
  echo "$errors check(s) failed." >&2
  $DRY_RUN || exit 1
fi

echo "Upload: ${#files[@]} files, $((total / 1048576)) MB"
for f in "${files[@]}"; do printf '  %-32s %8s KB\n' "$(basename "$f")" "$(($(size "$f") / 1024))"; done
echo
printf 'Command:\n '
printf ' %q' "${cmd[@]}"
echo

if $DRY_RUN; then
  echo
  echo "Release notes:"
  sed 's/^/  | /' "$notes"
  echo
  if ((errors)); then
    echo "Dry run: nothing created. Fix the $errors failed check(s) first." >&2
    exit 1
  fi
  echo "Dry run: nothing created."
  exit 0
fi

"${cmd[@]}"
echo
if $DRAFT; then
  echo "Draft created. Check it, then publish it in the web UI or with:"
  echo "  gh release edit $tag --repo $REPO --draft=false --latest"
fi
echo "Then deploy the demo: gh workflow run pages.yml --repo $REPO --ref main"

#!/usr/bin/env bash
set -eo pipefail

usage() {
  echo "usage: $0 notes <repo-slug> <new-tag> [previous-tag]" >&2
  echo "       $0 latest <tag> <artifact>..." >&2
  echo "       $0 prune" >&2
  exit 2
}

generate_notes() {
  if [ "$#" -lt 2 ]; then usage; fi
  repo_slug="$1"
  new_tag="$2"
  prev_tag="${3:-}"
  mkdir -p .release
  if [ -z "$prev_tag" ]; then
    prev_tag="$(git tag --list | grep -E '^v?[0-9]+\.[0-9]+\.[0-9]+([+-].*)?$' | grep -vx latest | sort -V | tail -n1)"
  fi
  if [ -n "$prev_tag" ]; then
    range="$prev_tag..HEAD"
  else
    range="HEAD"
  fi
  work="$(mktemp -d)"
  git log --no-merges --reverse --format='%H%x09%s' "$range" | while IFS=$'\t' read -r sha subject; do
    case "$subject" in
      "chore(release):"*|"chore: bump version to "*|"Bump: "*) continue ;;
    esac
    printf -- '- %s ([%s](https://tangled.org/%s/commit/%s))\n' "$subject" "${sha:0:7}" "$repo_slug" "$sha"
  done > "$work/lines.md"
  if [ ! -s "$work/lines.md" ]; then
    sha="$(git rev-parse HEAD)"
    subject="$(git log -1 --format='%s' HEAD)"
    printf -- '- %s ([%s](https://tangled.org/%s/commit/%s))\n' "$subject" "${sha:0:7}" "$repo_slug" "$sha" > "$work/lines.md"
  fi
  {
    echo "What's Changed"
    echo
    cat "$work/lines.md"
    echo
    if [ -n "$prev_tag" ]; then
      echo "Full Changelog: [$prev_tag...$new_tag](https://tangled.org/$repo_slug/compare/$prev_tag...$new_tag)"
    else
      echo "Full Changelog: [$new_tag](https://tangled.org/$repo_slug/tags/$new_tag)"
    fi
  } > .release/notes.md
  rm -rf "$work"
  cat .release/notes.md
}

prune_artifacts() {
  keep="${PRUNE_KEEP:-5}"
  : "${TANGLED_REPO_REPO_DID:?TANGLED_REPO_REPO_DID is missing}"
  : "${TANGLED_REPO_KNOT:?TANGLED_REPO_KNOT is missing}"
  dry_run="${PRUNE_DRY_RUN:-false}"
  case "$(printf '%s' "$dry_run" | tr '[:upper:]' '[:lower:]')" in
    true|1|yes|on) dry_run=true ;;
    false|0|no|off|"") dry_run=false ;;
    *) echo "invalid PRUNE_DRY_RUN: $dry_run" >&2; exit 1 ;;
  esac
  mapfile -t tags < <(git tag --list | grep -E '^v?[0-9]+\.[0-9]+\.[0-9]+([+-].*)?$' | grep -vx latest | sort -Vr)
  if [ "${#tags[@]}" -le "$keep" ]; then
    echo "prune: only ${#tags[@]} release tags, keeping $keep"
    return 0
  fi
  declare -A keep_oid=() old_oid=()
  for i in "${!tags[@]}"; do
    oid="$(git rev-list -n 1 "${tags[$i]}")"
    if [ "$i" -lt "$keep" ]; then
      keep_oid["$oid"]=1
    else
      old_oid["$oid"]=1
    fi
  done
  echo "prune: keeping ${tags[*]:0:$keep}"
  latest_oid="$(git rev-list -n 1 latest 2>/dev/null || true)"
  if [ -n "$latest_oid" ]; then
    keep_oid["$latest_oid"]=1
    echo "prune: keeping latest commit $latest_oid"
  fi
  xrpc="https://$TANGLED_REPO_KNOT/xrpc"
  work="$(mktemp -d)"
  cursor=""
  while :; do
    curl_args=(-fsS --http1.1 --retry 5 --retry-delay 3 --retry-connrefused --retry-all-errors -G
      --data-urlencode "repo=$TANGLED_REPO_REPO_DID"
      --data-urlencode "collection=org.tangled.repo.artifact"
      --data-urlencode "limit=100")
    if [ -n "$cursor" ]; then
      curl_args+=(--data-urlencode "cursor=$cursor")
    fi
    curl "${curl_args[@]}" "$xrpc/com.atproto.repo.listRecords" > "$work/page.json"
    jq -r '.records[]? | [.uri, .value.subject.oid, (.value.name // ""), ((.value.artifact.size // 0) | tostring)] | @tsv' "$work/page.json" >> "$work/records.tsv"
    cursor="$(jq -r '.cursor // empty' "$work/page.json")"
    [ -n "$cursor" ] || break
  done
  : > "$work/delete.tsv"
  if [ -f "$work/records.tsv" ]; then
    while IFS=$'\t' read -r uri oid name size; do
      [ -n "${old_oid[$oid]+x}" ] || continue
      [ -z "${keep_oid[$oid]+x}" ] || continue
      printf '%s\t%s\t%s\t%s\n' "${uri##*/}" "$oid" "$name" "$size" >> "$work/delete.tsv"
    done < "$work/records.tsv"
  fi
  count="$(wc -l < "$work/delete.tsv" | tr -d ' ')"
  bytes="$(awk -F'\t' '{s += $4} END {printf "%d", s + 0}' "$work/delete.tsv")"
  if [ "$count" -eq 0 ]; then
    echo "prune: no old artifacts to remove"
    rm -rf "$work"
    return 0
  fi
  if [ "$dry_run" = "true" ]; then
    while IFS=$'\t' read -r rkey oid name size; do
      echo "prune: would delete $name ($size bytes) $rkey"
    done < "$work/delete.tsv"
    echo "prune: dry run, $count artifacts ($bytes bytes)"
    rm -rf "$work"
    return 0
  fi
  : "${TANGLED_APP_PASSWORD:?TANGLED_APP_PASSWORD secret is missing}"
  goat account login -u dontblameme.dontblameme.dev -p "$TANGLED_APP_PASSWORD" >/dev/null
  token="$(goat account service-auth --aud "$TANGLED_REPO_REPO_DID" --lxm com.atproto.repo.deleteRecord)"
  while IFS=$'\t' read -r rkey oid name size; do
    payload="$(jq -n --arg repo "$TANGLED_REPO_REPO_DID" --arg rkey "$rkey" \
      '{repo: $repo, collection: "org.tangled.repo.artifact", rkey: $rkey}')"
    curl -fsS --http1.1 --retry 5 --retry-delay 3 --retry-connrefused --retry-all-errors \
      "$xrpc/com.atproto.repo.deleteRecord" \
      -H "Authorization: Bearer $token" \
      -H "Content-Type: application/json" \
      --data-binary "$payload" >/dev/null
    echo "prune: deleted $name ($size bytes) $rkey"
  done < "$work/delete.tsv"
  echo "prune: removed $count artifacts ($bytes bytes)"
  rm -rf "$work"
}

advance_latest() {
  if [ "$#" -lt 2 ]; then usage; fi
  tag="$1"
  shift
  : "${TANGLED_REPO_REPO_DID:?TANGLED_REPO_REPO_DID is missing}"
  : "${TANGLED_REPO_KNOT:?TANGLED_REPO_KNOT is missing}"
  : "${TANGLED_REPO_URL:?TANGLED_REPO_URL is missing}"
  tag_commit="$(git rev-parse --verify "refs/tags/$tag^{commit}")"
  newest="$(git tag --list | grep -E '^v?[0-9]+\.[0-9]+\.[0-9]+([+-].*)?$' | grep -vx latest | sort -V | tail -n1)"
  if [ "$tag" != "$newest" ]; then
    echo "latest: skipping $tag because newest release tag is $newest"
    return 0
  fi
  xrpc="https://$TANGLED_REPO_KNOT/xrpc"
  work="$(mktemp -d)"
  cursor=""
  : > "$work/records.tsv"
  while :; do
    curl_args=(-fsS --http1.1 --retry 5 --retry-delay 3 --retry-connrefused --retry-all-errors -G
      --data-urlencode "repo=$TANGLED_REPO_REPO_DID"
      --data-urlencode "collection=org.tangled.repo.artifact"
      --data-urlencode "limit=100")
    if [ -n "$cursor" ]; then
      curl_args+=(--data-urlencode "cursor=$cursor")
    fi
    curl "${curl_args[@]}" "$xrpc/com.atproto.repo.listRecords" > "$work/page.json"
    jq -r --arg oid "$tag_commit" '
      .records[]? | select(.value.subject.oid == $oid) |
      [.value.name, (.value.artifact.ref."$link" // ""), ((.value.artifact.size // 0) | tostring)] | @tsv
    ' "$work/page.json" >> "$work/records.tsv"
    cursor="$(jq -r '.cursor // empty' "$work/page.json")"
    [ -n "$cursor" ] || break
  done
  for name in "$@"; do
    record="$(awk -F'\t' -v n="$name" '$1 == n { print $2 "\t" $3; exit }' "$work/records.tsv")"
    if [ -z "$record" ]; then
      echo "latest: missing release artifact '$name' for $tag ($tag_commit)" >&2
      rm -rf "$work"
      return 1
    fi
    IFS=$'\t' read -r cid size <<< "$record"
    status="$(curl -sS -o "$work/blob" -w '%{http_code}' -G "$xrpc/com.atproto.sync.getBlob" \
      --data-urlencode "did=$TANGLED_REPO_REPO_DID" \
      --data-urlencode "cid=$cid" || true)"
    if [ "$status" != "200" ]; then
      echo "latest: download failed for artifact '$name' ($tag, HTTP ${status:-none})" >&2
      rm -rf "$work"
      return 1
    fi
    actual="$(wc -c < "$work/blob" | tr -d ' ')"
    if [ "$actual" != "$size" ]; then
      echo "latest: artifact '$name' size mismatch for $tag (expected $size, got $actual)" >&2
      rm -rf "$work"
      return 1
    fi
  done
  rm -rf "$work"
  old_latest="$(git ls-remote "$TANGLED_REPO_URL" refs/tags/latest | awk '$2 == "refs/tags/latest" { print $1; exit }')"
  if [ "$old_latest" = "$tag_commit" ]; then
    echo "latest: already at $tag ($tag_commit)"
    return 0
  fi
  git -c tag.gpgsign=false tag -f latest "$tag_commit" >/dev/null
  : "${TANGLED_APP_PASSWORD:?TANGLED_APP_PASSWORD secret is missing}"
  goat account login -u dontblameme.dontblameme.dev -p "$TANGLED_APP_PASSWORD" >/dev/null
  tok="$(goat account service-auth --aud "$TANGLED_REPO_REPO_DID" --lxm org.tangled.git.receivePack)"
  if [ -n "$old_latest" ]; then
    git -c http.extraHeader="Authorization: Bearer $tok" push \
      --force-with-lease="refs/tags/latest:$old_latest" "$TANGLED_REPO_URL" "refs/tags/latest"
  else
    git -c http.extraHeader="Authorization: Bearer $tok" push "$TANGLED_REPO_URL" "refs/tags/latest"
  fi
  echo "latest: moved to $tag ($tag_commit)"
}
cmd="${1:-}"
case "$cmd" in
  notes) shift; generate_notes "$@" ;;
  prune) shift; prune_artifacts "$@" ;;
  latest) shift; advance_latest "$@" ;;
  *) usage ;;
esac
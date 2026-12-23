#!/usr/bin/env bash
set -eo pipefail
if [ "$#" -lt 4 ]; then
  echo "usage: $0 <owner/repo> <tag> <title> <body-file> [asset ...]" >&2
  exit 2
fi
repo="$1"
tag="$2"
title="$3"
body_file="$4"
shift 4
: "${GITHUB_RELEASE_TOKEN:?GITHUB_RELEASE_TOKEN secret is missing}"
api="https://api.github.com/repos/$repo"
auth=(-H "Authorization: Bearer $GITHUB_RELEASE_TOKEN" -H "User-Agent: tangled-ci" -H "Accept: application/vnd.github+json")
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
existing="$(curl -fsS "${auth[@]}" "$api/releases/tags/$tag" 2>/dev/null || true)"
if [ -n "$existing" ]; then
  release_id="$(printf '%s' "$existing" | jq -r '.id')"
  if [ "$body_file" = "-" ]; then
    payload="$(jq -n --arg title "$title" '{name:$title,draft:false,prerelease:false}')"
  else
    payload="$(jq -n --arg title "$title" --rawfile body "$body_file" '{name:$title,body:$body,draft:false,prerelease:false}')"
  fi
  printf '%s' "$payload" > "$work/update.json"
  curl -fsS -X PATCH "${auth[@]}" -H "Content-Type: application/json" \
    --data-binary @"$work/update.json" "$api/releases/$release_id" > "$work/release.json"
  existing_assets="$(curl -fsS "${auth[@]}" "$api/releases/$release_id/assets?per_page=100")"
else
  if [ "$body_file" = "-" ]; then
    payload="$(jq -n --arg tag "$tag" --arg title "$title" \
      '{tag_name:$tag,name:$title,draft:false,prerelease:false,generate_release_notes:true}')"
  else
    payload="$(jq -n --arg tag "$tag" --arg title "$title" --rawfile body "$body_file" \
      '{tag_name:$tag,name:$title,body:$body,draft:false,prerelease:false}')"
  fi
  printf '%s' "$payload" > "$work/create.json"
  status="$(curl -sS -o "$work/create-response.json" -w '%{http_code}' -X POST "${auth[@]}" -H "Content-Type: application/json" \
    --data-binary @"$work/create.json" "$api/releases")"
  if [ "$status" = "201" ]; then
    cp "$work/create-response.json" "$work/release.json"
  elif [ "$status" = "422" ]; then
    curl -fsS "${auth[@]}" "$api/releases/tags/$tag" > "$work/release.json"
  else
    echo "failed to create GitHub release $tag (HTTP $status)" >&2
    cat "$work/create-response.json" >&2
    exit 1
  fi
  release_id="$(jq -r '.id' "$work/release.json")"
  existing_assets='[]'
fi
for asset in "$@"; do
  [ -f "$asset" ] || { echo "missing asset: $asset" >&2; exit 1; }
  name="$(basename "$asset")"
  old_id="$(printf '%s' "$existing_assets" | jq -r --arg n "$name" '.[] | select(.name == $n) | .id' | head -n1)"
  if [ -n "$old_id" ] && [ "$old_id" != "null" ]; then
    curl -fsS -X DELETE "${auth[@]}" "$api/releases/assets/$old_id" > /dev/null
  fi
  upload_url="https://uploads.github.com/repos/$repo/releases/$release_id/assets?name=$(jq -rn --arg n "$name" '$n|@uri')"
  curl -fsS -X POST "${auth[@]}" -H "Content-Type: application/octet-stream" \
    --data-binary @"$asset" "$upload_url" > /dev/null
  echo "uploaded GitHub release asset $name"
done
echo "published GitHub release $tag"

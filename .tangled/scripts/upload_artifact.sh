#!/usr/bin/env bash
set -euo pipefail
if [ "$#" -lt 3 ]; then
  echo "usage: $0 <file> <content-type> <commit-oid> [artifact-name]" >&2
  exit 2
fi
file="$1"
content_type="$2"
oid="$3"
name="${4:-$(basename "$file")}"
: "${TANGLED_APP_PASSWORD:?TANGLED_APP_PASSWORD secret is missing}"
: "${TANGLED_REPO_REPO_DID:?TANGLED_REPO_REPO_DID is missing}"
: "${TANGLED_REPO_KNOT:?TANGLED_REPO_KNOT is missing}"
goat account login -u dontblameme.dontblameme.dev -p "$TANGLED_APP_PASSWORD" >/dev/null
token() { goat account service-auth --aud "$TANGLED_REPO_REPO_DID" --lxm "$1"; }
xrpc="https://$TANGLED_REPO_KNOT/xrpc"
blob="$(curl -fsS "$xrpc/com.atproto.repo.uploadBlob" \
  -H "Authorization: Bearer $(token com.atproto.repo.uploadBlob)" \
  -H "Content-Type: $content_type" \
  --data-binary "@$file" | jq -c .blob)"
[ -n "$blob" ] && [ "$blob" != "null" ] || { echo "uploadBlob failed for $file" >&2; exit 1; }
jq -n \
  --arg repo "$TANGLED_REPO_REPO_DID" \
  --arg oid "$oid" \
  --arg name "$name" \
  --arg now "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
  --argjson blob "$blob" \
  '{repo: $repo, collection: "org.tangled.repo.artifact", record: {
      "$type": "org.tangled.repo.artifact",
      subject: {"$type": "org.tangled.git.oid", oid: $oid},
      name: $name,
      createdAt: $now,
      artifact: $blob
  }}' | curl -fsS "$xrpc/com.atproto.repo.createRecord" \
    -H "Authorization: Bearer $(token com.atproto.repo.createRecord)" \
    -H "Content-Type: application/json" \
    --data-binary @- >/dev/null
echo "uploaded artifact $name for $oid"

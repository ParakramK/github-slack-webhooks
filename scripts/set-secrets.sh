#!/usr/bin/env bash
# Prompts for each value one at a time (hidden input) and stores it as a
# GitHub Actions secret or variable on this repository via the REST API.
# Run from the repository root: ./scripts/set-secrets.sh
# Auth: set GH_TOKEN in the environment or answer the token prompt.
# The token is used only for this session: never printed, stored, or disk-written.
# Requirements: curl, python3 with PyNaCl (pip install pynacl), git.
set -uo pipefail

if ! command -v curl >/dev/null 2>&1; then
  echo "error: curl not found. Install curl and re-run." >&2
  exit 1
fi
if ! python3 -c 'import nacl.public' >/dev/null 2>&1; then
  echo "error: python3 with PyNaCl not found. Install with: pip install pynacl" >&2
  exit 1
fi

remote_url="$(git remote get-url origin 2>/dev/null)"
repo="${remote_url#*github.com[:/]}"
repo="${repo%.git}"
case "$repo" in
  */*) ;;
  *)
    echo "error: could not detect owner/repo from git remote 'origin' ($remote_url)" >&2
    exit 1
    ;;
esac

if [ -z "${GH_TOKEN:-}" ] && [ -z "${GITHUB_TOKEN:-}" ]; then
  printf 'GitHub token (hidden; needs Actions secrets+variables write on this repo): '
  read -rs prompted_token
  printf '\n'
  if [ -n "$prompted_token" ]; then
    export GH_TOKEN="$prompted_token"
  fi
  unset prompted_token
fi
GH_TOKEN="${GH_TOKEN:-${GITHUB_TOKEN:-}}"
if [ -z "$GH_TOKEN" ]; then
  echo "error: no GitHub token. Set GH_TOKEN or answer the prompt." >&2
  exit 1
fi

api() {
  curl -fsSL \
    -H "Authorization: Bearer $GH_TOKEN" \
    -H "Accept: application/vnd.github+json" \
    -H "X-GitHub-Api-Version: 2022-11-28" \
    "$@"
}

if ! api "https://api.github.com/repos/$repo" >/dev/null 2>&1; then
  echo "error: token cannot access $repo. Needs Actions secrets and variables write permission." >&2
  exit 1
fi

set_secret() {
  local name="$1" value="$2" key_json public_key key_id encrypted payload
  key_json="$(api "https://api.github.com/repos/$repo/actions/secrets/public-key")" || return 1
  public_key="$(printf %s "$key_json" | python3 -c 'import json,sys; print(json.load(sys.stdin)["key"])')"
  key_id="$(printf %s "$key_json" | python3 -c 'import json,sys; print(json.load(sys.stdin)["key_id"])')"
  encrypted="$(printf %s "$value" | PUBLIC_KEY="$public_key" python3 -c '
import base64, os, sys
from nacl.encoding import Base64Encoder
from nacl.public import PublicKey, SealedBox
box = SealedBox(PublicKey(base64.b64decode(os.environ["PUBLIC_KEY"])))
sys.stdout.write(base64.b64encode(box.encrypt(sys.stdin.buffer.read())).decode())
')"
  payload="$(python3 -c 'import json,sys; print(json.dumps({"encrypted_value": sys.argv[1], "key_id": sys.argv[2]}))' "$encrypted" "$key_id")"
  api -X PUT -H "Content-Type: application/json" -d "$payload" \
    "https://api.github.com/repos/$repo/actions/secrets/$name" >/dev/null
}

set_variable() {
  local name="$1" value="$2" payload status
  payload="$(python3 -c 'import json,sys; print(json.dumps({"name": sys.argv[1], "value": sys.argv[2]}))' "$name" "$value")"
  status="$(curl -sS -o /dev/null -w '%{http_code}' -X POST \
    -H "Authorization: Bearer $GH_TOKEN" -H "Accept: application/vnd.github+json" \
    -H "X-GitHub-Api-Version: 2022-11-28" -H "Content-Type: application/json" -d "$payload" \
    "https://api.github.com/repos/$repo/actions/variables")"
  case "$status" in
    201) return 0 ;;
    409 | 422)
      api -X PATCH -H "Content-Type: application/json" -d "$payload" \
        "https://api.github.com/repos/$repo/actions/variables/$name" >/dev/null
      ;;
    *)
      echo "error: variable create for $name returned HTTP $status" >&2
      return 1
      ;;
  esac
}

echo "Setting GitHub Actions secrets and variables on $repo"
echo "Press Enter on an empty prompt to skip that variable."

# Each entry: KIND|NAME|what to paste
items=(
  "secret|VERCEL_TOKEN|Vercel access token (create at vercel.com/account/tokens)"
  "variable|VERCEL_ORG_ID|Team/org id from .vercel/project.json after 'vercel link'"
  "variable|VERCEL_PROJECT_ID|Project id from .vercel/project.json after 'vercel link'"
  "secret|GIT_WEBHOOK_SECRET|Shared secret, must match the GitHub webhook setting (synced to Vercel as GITHUB_WEBHOOK_SECRET)"
  "secret|SLACK_WEBHOOK_URL|Slack Incoming Webhook URL (https://hooks.slack.com/...)"
  "secret|UPSTASH_REDIS_REST_URL|Upstash REST URL (https://...upstash.io, not rediss://)"
  "secret|UPSTASH_REDIS_REST_TOKEN|Upstash REST token"
)

for item in "${items[@]}"; do
  kind="${item%%|*}"
  rest="${item#*|}"
  name="${rest%%|*}"
  hint="${rest##*|}"
  printf '%s (%s): ' "$name" "$hint"
  read -rs value
  printf '\n'
  if [ -z "$value" ]; then
    echo "skipped $name"
    continue
  fi
  if [ "$kind" = "secret" ]; then
    fn=set_secret
  else
    fn=set_variable
  fi
  if $fn "$name" "$value"; then
    echo "set $name ($kind)"
  else
    echo "error: failed to set $name (continuing)" >&2
  fi
  unset value
done

echo "Done. Verify in the repo under Settings -> Secrets and variables -> Actions."

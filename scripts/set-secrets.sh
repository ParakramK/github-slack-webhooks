#!/usr/bin/env bash
# Prompts for each secret one at a time (hidden input) and stores it as a
# GitHub Actions secret on this repository via the gh CLI.
# Run from the repository root: ./scripts/set-secrets.sh
set -uo pipefail

if ! command -v gh >/dev/null 2>&1; then
  echo "error: gh CLI not found. Install it, then run: gh auth login" >&2
  exit 1
fi

repo="$(gh repo view --json nameWithOwner --jq .nameWithOwner 2>/dev/null)"
if [ -z "$repo" ]; then
  echo "error: could not detect the GitHub repository. Run this from the repo root." >&2
  exit 1
fi

if ! gh auth status >/dev/null 2>&1; then
  echo "error: gh is not authenticated. Run: gh auth login" >&2
  exit 1
fi

echo "Setting GitHub Actions secrets on $repo"
echo "Press Enter on an empty prompt to skip that variable."

# Each entry: SECRET_NAME|what to paste
items=(
  "VERCEL_TOKEN|Vercel access token (create at vercel.com/account/tokens)"
  "VERCEL_ORG_ID|Team/org id from .vercel/project.json after 'vercel link'"
  "VERCEL_PROJECT_ID|Project id from .vercel/project.json after 'vercel link'"
  "GITHUB_WEBHOOK_SECRET|Shared secret, must match the GitHub webhook setting"
  "SLACK_WEBHOOK_URL|Slack Incoming Webhook URL (https://hooks.slack.com/...)"
  "UPSTASH_REDIS_REST_URL|Upstash REST URL (https://...upstash.io, not rediss://)"
  "UPSTASH_REDIS_REST_TOKEN|Upstash REST token"
)

for item in "${items[@]}"; do
  name="${item%%|*}"
  hint="${item##*|}"
  printf '%s (%s): ' "$name" "$hint"
  read -rs value
  printf '\n'
  if [ -z "$value" ]; then
    echo "skipped $name"
    continue
  fi
  if printf %s "$value" | gh secret set "$name" --repo "$repo"; then
    echo "set $name"
  else
    echo "error: failed to set $name (continuing)" >&2
  fi
  unset value
done

echo "Done. Verify with: gh secret list --repo $repo"

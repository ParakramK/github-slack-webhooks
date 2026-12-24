#!/usr/bin/env bash
# Prompts for each secret one at a time (hidden input) and stores it as a
# GitHub Actions secret on this repository via the gh CLI.
# Run from the repository root: ./scripts/set-secrets.sh
# Auth: set GH_TOKEN in the environment, answer the token prompt, or use an
# existing `gh auth login` session. A prompted token is exported only for the
# gh subprocesses of this run; it is never printed, stored, or written to disk.
set -uo pipefail

if ! command -v gh >/dev/null 2>&1; then
  echo "error: gh CLI not found. Install it, then run: gh auth login" >&2
  exit 1
fi

if [ -z "${GH_TOKEN:-}" ] && [ -z "${GITHUB_TOKEN:-}" ]; then
  printf 'GitHub token (hidden, Enter to use existing gh login; needs Actions secrets write): '
  read -rs prompted_token
  printf '\n'
  if [ -n "$prompted_token" ]; then
    export GH_TOKEN="$prompted_token"
  fi
  unset prompted_token
fi

repo="$(gh repo view --json nameWithOwner --jq .nameWithOwner 2>/dev/null)"
if [ -z "$repo" ]; then
  echo "error: could not detect the GitHub repository. Run this from the repo root." >&2
  exit 1
fi

if ! gh auth status >/dev/null 2>&1; then
  echo "error: gh authentication failed. Check the token (needs access to this repo with Actions secrets write) or run: gh auth login" >&2
  exit 1
fi

echo "Setting GitHub Actions secrets and variables on $repo"
echo "Press Enter on an empty prompt to skip that variable."

# Each entry: KIND|NAME|what to paste. Variables are non-sensitive (visible
# in workflow runs); secrets are masked. Only VERCEL_TOKEN/ORG_ID/PROJECT_ID
# classification matters: token is a secret, the two IDs are variables.
items=(
  "secret|VERCEL_TOKEN|Vercel access token (create at vercel.com/account/tokens)"
  "variable|VERCEL_ORG_ID|Team/org id from .vercel/project.json after 'vercel link'"
  "variable|VERCEL_PROJECT_ID|Project id from .vercel/project.json after 'vercel link'"
  "secret|GITHUB_WEBHOOK_SECRET|Shared secret, must match the GitHub webhook setting"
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
  if printf %s "$value" | gh "$kind" set "$name" --repo "$repo"; then
    echo "set $name ($kind)"
  else
    echo "error: failed to set $name (continuing)" >&2
  fi
  unset value
done

echo "Done. Verify with: gh secret list --repo $repo && gh variable list --repo $repo"

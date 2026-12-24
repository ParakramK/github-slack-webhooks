# GitHub to Slack Webhook

A lightweight service that receives GitHub repository webhooks, verifies them, and forwards readable notifications to Slack using Slack Incoming Webhooks.

## How it works

```
GitHub Repository -> GitHub Webhook -> POST /api/webhooks/github (Fastify, on Vercel)
  -> HMAC-SHA256 signature check over the raw body
  -> event normalization (only the fields needed for the message)
  -> delivery deduplication by X-GitHub-Delivery
  -> Block Kit message -> Slack Incoming Webhook -> your Slack channel
```

One Slack destination is configured per deployment through `SLACK_WEBHOOK_URL`. Business logic (normalization, formatting, delivery) is independent of Fastify so routing and destinations can grow later.

## Supported GitHub events

| Event          | Actions                                                                        | Message includes                                                                        |
| -------------- | ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| `push`         | any push                                                                       | repository, pusher, branch, commit count, up to 5 commit subjects, link to compare view |
| `pull_request` | opened, closed, merged, reopened, edited, ready_for_review, converted_to_draft | PR number, title, author, source -> target branch, link                                 |
| `issues`       | opened, closed, reopened, assigned, unassigned, labeled, deleted               | issue number, title, author, assignees, labels, link                                    |
| `release`      | published, created, deleted, prereleased                                       | release name, tag, author, description (truncated), link                                |
| `workflow_run` | requested, in_progress, completed                                              | workflow name, branch, short commit SHA, status, conclusion, link                       |

Unknown events and unsupported actions are acknowledged with `200 {"status":"ignored"}` and never forwarded. Raw GitHub payloads are never sent to Slack.

Example notification (merged pull request):

```
GitHub | Pull Request Merged
Repository: organization/api-service
PR #142: Add backup encryption
Author: developer
Branch: feature/backup-encryption -> main
[ View Pull Request ]
```

## Endpoints

- `GET /api/health` returns `{"status":"ok"}`.
- `POST /api/webhooks/github` accepts GitHub deliveries. Responses: `200` accepted (Slack delivered), duplicate, or ignored; `400` malformed; `401` invalid or missing signature; `405` non-POST; `413` oversized body; `415` non-JSON content type; `502` Slack delivery failed; `500` internal error. Errors are structured as `{"error":{"code":"...","message":"..."}}` and never contain secrets or payloads.

## Requirements

- Node.js 22 LTS (see `.nvmrc`)
- pnpm (version pinned in `package.json` under `packageManager`; run `corepack enable` or install pnpm globally)
- A GitHub repository where you can add a webhook
- A Slack workspace where you can create an Incoming Webhook
- For production: an Upstash Redis database (see below)

## Local development

```bash
pnpm install
cp .env.example .env   # then fill in real values locally; never commit .env
pnpm dev               # tsx watch on src/index.ts, port from PORT (default 3000)
```

Verify it is up:

```bash
curl http://localhost:3000/api/health
```

Send a signed test delivery locally (signature computed with openssl):

```bash
export GITHUB_WEBHOOK_SECRET=...   # must match your .env value
BODY=$(cat tests/fixtures/push.json)
SIG=$(printf %s "$BODY" | openssl dgst -sha256 -hmac "$GITHUB_WEBHOOK_SECRET" | sed 's/^.*= //')
curl -X POST http://localhost:3000/api/webhooks/github \
  -H 'content-type: application/json' \
  -H "x-hub-signature-256: sha256=$SIG" \
  -H 'x-github-event: push' \
  -H 'x-github-delivery: local-test-1' \
  -d "$BODY"
```

Without Upstash variables set, local development uses an in-memory delivery store. That is fine locally and in tests, and provides no production guarantee (see Known limitations).

## pnpm commands

| Command           | What it does                                             |
| ----------------- | -------------------------------------------------------- |
| `pnpm dev`        | Run in watch mode with tsx                               |
| `pnpm build`      | Compile TypeScript to `dist/`                            |
| `pnpm start`      | Run the compiled server                                  |
| `pnpm test`       | Run the Vitest suite once                                |
| `pnpm test:watch` | Run Vitest in watch mode                                 |
| `pnpm typecheck`  | `tsc --noEmit` (strict)                                  |
| `pnpm lint`       | ESLint                                                   |
| `pnpm format`     | Prettier write (lockfile excluded via `.prettierignore`) |
| `pnpm audit`      | Dependency vulnerability audit                           |

## Environment variables

All variables are validated at startup with Zod. Invalid configuration fails fast and names the offending fields only, never values.

| Variable                                | Required        | Default       | Notes                                                                                                  |
| --------------------------------------- | --------------- | ------------- | ------------------------------------------------------------------------------------------------------ |
| `NODE_ENV`                              | no              | `development` | `development`, `test`, or `production`                                                                 |
| `PORT`                                  | no              | `3000`        | Local listen port; Vercel sets this itself                                                             |
| `LOG_LEVEL`                             | no              | `info`        | Pino level                                                                                             |
| `REQUEST_TIMEOUT_MS`                    | no              | `30000`       | HTTP request timeout                                                                                   |
| `GITHUB_WEBHOOK_SECRET`                 | yes             | none          | Shared secret configured in the GitHub webhook. No default exists in any environment.                  |
| `GITHUB_WEBHOOK_MAX_BODY_BYTES`         | no              | `1048576`     | Max raw request body; larger requests get `413`                                                        |
| `SLACK_WEBHOOK_URL`                     | yes             | none          | Must be `https://hooks.slack.com/...`; anything else is rejected at startup                            |
| `SLACK_TIMEOUT_MS`                      | no              | `5000`        | Per-request Slack timeout                                                                              |
| `UPSTASH_REDIS_REST_URL`                | production only | none          | Must use https. Required when `NODE_ENV=production`                                                    |
| `UPSTASH_REDIS_REST_TOKEN`              | production only | none          | Must be set together with the URL above                                                                |
| `KV_REST_API_URL` / `KV_REST_API_TOKEN` | no              | none          | Aliases for the pair above, set automatically when Redis is provisioned through the Vercel Marketplace |

## GitHub webhook configuration

1. In the target repository, open **Settings -> Webhooks -> Add webhook**.
2. **Payload URL:** `https://<your-deployment-domain>/api/webhooks/github`
3. **Content type:** `application/json`
4. **Secret:** the same value as `GITHUB_WEBHOOK_SECRET` in your deployment environment.
5. **Events:** either "Send me everything" or select the supported events listed above.
6. Save. GitHub sends a `ping` event on creation; this service acknowledges it with `200 {"status":"ignored"}`.

To test a delivery later, open the webhook in repository settings, choose a recent delivery, and select **Redeliver**. Watch for the matching Slack message and the delivery response code.

## Slack Incoming Webhook setup

1. In Slack, create/configure an app with the **Incoming Webhooks** feature enabled for the target channel (Slack app settings: Features -> Incoming Webhooks -> Add New Webhook to Workspace).
2. Copy the webhook URL. It ends in `/services/T.../B.../<token>` and is treated as a secret.
3. Set it as `SLACK_WEBHOOK_URL` in your environment (local `.env` or Vercel project settings). Never commit it, and never put a real-shaped example URL in files - GitHub push protection will (correctly) block token-shaped strings even in examples.

## Testing

```bash
pnpm test
```

The suite covers signature verification (valid, invalid, missing, malformed, wrong secret, unicode, tampered), webhook handling (all supported events, unknown events/actions, missing headers, invalid JSON, oversized bodies, wrong methods), event normalization against the fixtures in `tests/fixtures/`, Slack formatting (escaping, truncation, commit cap), the Slack client (retries, permanent failures, timeouts, `Retry-After`, malformed 200 bodies), deduplication including concurrent duplicates, environment validation, and a log-redaction test proving secrets, signatures, and the Slack URL never reach the logs. Slack HTTP is fully mocked; tests never send real messages.

## Vercel deployment

The app is a standard Fastify server. Vercel detects the entry point at `src/index.ts` (it calls `listen()`) and builds one Vercel Function; no `vercel.json` or custom runtime is needed. Local development keeps running the same entry point.

1. **Link the project** (one time):
   ```bash
   npm i -g vercel   # or use npx vercel
   vercel link
   ```
2. **Configure environment variables** in the Vercel dashboard (Project Settings -> Environment Variables), for Production (and Preview if you use it): `NODE_ENV=production`, `GITHUB_WEBHOOK_SECRET`, `SLACK_WEBHOOK_URL`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`. Production cold starts refuse to boot without the Upstash pair, by design. Create the Upstash database in the Vercel Marketplace (Storage -> Redis) or the Upstash console.
3. **Deploy:**
   ```bash
   vercel deploy --prod
   ```
   Or push to GitHub and import the repository at vercel.com/new; later pushes to `main` redeploy automatically.
4. **Get the deployment URL** from the CLI output or the Vercel dashboard (for example `https://github-slack-webhooks.vercel.app`). Check health: `curl https://<domain>/api/health`.
5. **Configure the GitHub webhook** with the payload URL above and the same secret (see GitHub webhook configuration).
6. **Test delivery** by pushing a commit, opening a PR, or redelivering a past delivery from repository webhook settings; confirm the Slack message arrives.
7. **Inspect logs** in the Vercel dashboard under Logs (filter by path `/api/webhooks/github`), or with `vercel logs`. Logs contain delivery IDs and event kinds only - no payloads, signatures, or webhook URLs.

### GitHub Actions deployment

`.github/workflows/deploy.yml` deploys to production on every push to `main` (or manually via workflow_dispatch): it installs dependencies, runs typecheck and tests, syncs the app environment variables from GitHub Actions secrets into the Vercel Production environment, then runs `vercel build` and `vercel deploy --prebuilt --prod`.

Populate the secrets interactively, one at a time, with hidden input (requires `curl`, `git`, and `python3` with PyNaCl - `pip install pynacl` - used to sealed-box encrypt values for the GitHub API; provide a personal access token with Actions secrets and variables write access to this repository via the `GH_TOKEN` environment variable or the script's hidden prompt, it is only used for that script session):

```bash
./scripts/set-secrets.sh
```

It sets the secrets `VERCEL_TOKEN`, `GIT_WEBHOOK_SECRET`, `SLACK_WEBHOOK_URL`, `UPSTASH_REDIS_REST_URL`, and `UPSTASH_REDIS_REST_TOKEN`, plus the non-sensitive repository variables `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID` (the workflow reads those from `vars`, the token from `secrets`). The workflow maps the `GIT_WEBHOOK_SECRET` secret to the `GITHUB_WEBHOOK_SECRET` variable the app reads in Vercel. Get the IDs from `vercel link` (`.vercel/project.json`) and the token from your account tokens page. Note the distinction: GitHub Actions secrets are only visible inside workflows, which is why the workflow syncs the app variables into Vercel before deploying - the running function reads them from the Vercel project environment.

Preview deployments get their own domain and can use their own secret/Upstash database if you configure separate environment variables per environment.

## Troubleshooting

- **401 on every delivery:** secret mismatch between GitHub webhook settings and `GITHUB_WEBHOOK_SECRET`, or the signature header is being stripped or the body modified in transit. This service verifies the exact raw bytes.
- **502 from the webhook:** Slack delivery failed after internal retries (see `slack_delivery_failed`). Check the Slack webhook URL and that the Slack app/channel still exist. The delivery is deliberately not marked processed, so GitHub redelivery can retry it.
- **200 but nothing in Slack:** search logs for the delivery ID. `ignored` means unknown/unsupported event; `duplicate` means that `X-GitHub-Delivery` was already processed.
- **Function fails to start in Vercel:** usually `Invalid environment configuration` in runtime logs. In production the Upstash variables are mandatory; check all five required variables are set for the Production environment.
- **Actions deploy fails with "Could not retrieve Project Settings":** the `VERCEL_ORG_ID`/`VERCEL_PROJECT_ID` repository variables or the `VERCEL_TOKEN` secret are empty, swapped, or belong to different projects. Re-run `vercel link` locally, copy `orgId`/`projectId` from `.vercel/project.json` exactly, create the token in the account that owns the project, then re-run `./scripts/set-secrets.sh`. Verify the variables under repo Settings -> Secrets and variables -> Actions -> Variables (IDs are variables, not secrets).
- **Push rejected by GitHub secret scanning:** token-shaped example URLs trip push protection even when fake. Use non-token-shaped placeholders such as `REPLACE_WITH_YOUR_WEBHOOK`.
- **Local signed test gets 401:** the body you signed must be byte-identical to the body you send. Editing JSON after signing (or signing a different fixture) breaks the HMAC.

## Security considerations

- GitHub signatures are verified with HMAC-SHA256 over the exact raw body using `crypto.timingSafeEqual`, before any JSON parsing. Malformed signature formats are rejected before comparison.
- Request body size is capped (`413` beyond the limit) and requests time out (`REQUEST_TIMEOUT_MS`).
- The Slack webhook URL is a password-equivalent secret: validated to be https on `hooks.slack.com` at startup, never logged, never accepted from request input, and GitHub payload fields can never influence the outbound destination (SSRF-safe by construction: the only outbound URL is the configured one).
- User-controlled text (titles, branch names, commit messages, labels) is truncated and mrkdwn-escaped before formatting; links are only emitted for sane https URLs.
- Logs use a minimal request serializer and redaction. Secrets, signatures, payloads, and webhook URLs are never logged; a dedicated test enforces this.
- Secrets live only in environment variables (local `.env`, gitignored; production Vercel variables). `.env.example` contains placeholders only.
- If Slack URLs are ever stored in a database (multi-destination future), encrypt them with authenticated encryption (AES-256-GCM) under a separately managed key; do not store them in plaintext.

## Known limitations

- **Synchronous delivery:** Slack is called inside the webhook request and success is only acknowledged after Slack accepts the message. There is no queue. Stronger guarantees need a durable queue/outbox and a persistent delivery store claimed atomically - the `DeliveryStore` interface is the seam for that.
- **In-memory store is local-only:** without Upstash variables (local dev, tests) deduplication is per-process memory: no cross-instance guarantee, lost on restart. Production requires Upstash, and startup enforces it.
- **Has-then-mark window:** with the current `has`/`markProcessed` flow, two instances receiving the same delivery at the exact same moment can both pass the check. Closing this needs an atomic claim (`SET NX` before sending, release on failure) in the store implementation. A crash between Slack success and marking can also duplicate a message on redelivery.
- **Single destination:** one Slack webhook URL per deployment. Multi-repository/multi-destination routing is future work.
- **Slack retries are bounded** (default 2 retries, transient failures only, `Retry-After` honored up to 5s). Permanent Slack failures surface as `502` for GitHub to redeliver manually.

## Project layout

```
src/
  app.ts                 buildApp() factory (logger, error handling, wiring)
  index.ts               local/Vercel entry point (listen)
  config/env.ts          Zod-validated environment
  modules/
    health/              GET /api/health
    github/              webhook route + HMAC signature verification
    events/              typed event model, normalizer, processor
    slack/               Block Kit formatter + Incoming Webhook client
    delivery/            DeliveryStore interface, in-memory and Upstash stores
tests/
  fixtures/              example GitHub payloads
  unit/  integration/
api/                     none needed - Vercel detects src/index.ts
```

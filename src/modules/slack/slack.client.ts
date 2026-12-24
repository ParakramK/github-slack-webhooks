import type { SlackPayload } from "./slack.types.js";

export class SlackDeliveryError extends Error {
  readonly status: number | null;
  readonly retryable: boolean;

  constructor(message: string, status: number | null, retryable: boolean) {
    super(message);
    this.name = "SlackDeliveryError";
    this.status = status;
    this.retryable = retryable;
  }
}

export type FetchLike = (
  url: string,
  init: {
    method: string;
    headers: Record<string, string>;
    body: string;
    signal: AbortSignal;
  },
) => Promise<FetchResponseLike>;

export interface SlackClientOptions {
  webhookUrl: string;
  timeoutMs?: number;
  maxRetries?: number;
  fetchFn?: FetchLike;
  sleepFn?: (ms: number) => Promise<void>;
}

const MAX_RETRY_AFTER_MS = 5_000;

// Structural subset of the fetch Response this client actually uses. Avoids
// depending on complete global fetch typings being present in every build
// environment that type-checks this file.
interface FetchResponseLike {
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
}

function retryAfterMs(response: FetchResponseLike): number | null {
  const raw = response.headers.get("retry-after");
  if (raw === null) return null;
  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(seconds * 1000, MAX_RETRY_AFTER_MS);
  }
  const dateMs = Date.parse(raw);
  if (!Number.isNaN(dateMs)) {
    return Math.min(Math.max(dateMs - Date.now(), 0), MAX_RETRY_AFTER_MS);
  }
  return null;
}

/**
 * Sends a payload to Slack. Retries only transient failures (network, timeout,
 * 429, 5xx) with bounded backoff; permanent 4xx failures are not retried.
 * Error messages never include the webhook URL or the response body.
 */
export async function sendToSlack(
  payload: SlackPayload,
  options: SlackClientOptions,
): Promise<void> {
  const timeoutMs = options.timeoutMs ?? 5_000;
  const maxRetries = options.maxRetries ?? 2;
  const fetchFn = options.fetchFn ?? (fetch as unknown as FetchLike);
  const sleepFn = options.sleepFn ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const isLastAttempt = attempt === maxRetries;
    let response: FetchResponseLike;
    try {
      response = await fetchFn(options.webhookUrl, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      if (isLastAttempt) {
        throw new SlackDeliveryError("Slack delivery failed due to a network error", null, true);
      }
      await sleepFn(250 * 2 ** attempt);
      continue;
    }

    if (response.ok) {
      const text = await response.text().catch(() => "");
      const trimmed = text.trim();
      if (trimmed !== "" && trimmed !== "ok") {
        throw new SlackDeliveryError(
          "Slack delivery returned a malformed response",
          response.status,
          false,
        );
      }
      return;
    }

    const retryable = response.status === 429 || response.status >= 500;
    if (!retryable || isLastAttempt) {
      throw new SlackDeliveryError(
        `Slack delivery failed with status ${response.status}`,
        response.status,
        retryable,
      );
    }
    await sleepFn(retryAfterMs(response) ?? 250 * 2 ** attempt);
  }
}

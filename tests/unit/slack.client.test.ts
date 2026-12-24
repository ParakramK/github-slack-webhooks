import { describe, expect, it, vi } from "vitest";

import { sendToSlack, SlackDeliveryError } from "../../src/modules/slack/slack.client.js";

const payload = { text: "hi", blocks: [] };
const url = "https://hooks.slack.com/services/T1/B1/secret-token-x";

function response(status: number, headers: Record<string, string> = {}): Response {
  return new Response("ok", { status, headers });
}

describe("sendToSlack", () => {
  it("succeeds without retries on 200", async () => {
    const fetchFn = vi.fn(async () => response(200));
    await sendToSlack(payload, { webhookUrl: url, fetchFn, sleepFn: async () => {} });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("retries transient 5xx failures then succeeds", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(response(500))
      .mockResolvedValueOnce(response(200));
    const sleeps: number[] = [];
    await sendToSlack(payload, {
      webhookUrl: url,
      fetchFn,
      sleepFn: async (ms) => {
        sleeps.push(ms);
      },
    });
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(sleeps).toHaveLength(1);
  });

  it("does not retry permanent 4xx failures and never leaks the URL", async () => {
    const fetchFn = vi.fn(async () => response(400));
    const err = await sendToSlack(payload, {
      webhookUrl: url,
      fetchFn,
      sleepFn: async () => {},
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SlackDeliveryError);
    expect((err as SlackDeliveryError).message).not.toContain(url);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("honors Retry-After on 429", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(response(429, { "retry-after": "2" }))
      .mockResolvedValueOnce(response(200));
    const sleeps: number[] = [];
    await sendToSlack(payload, {
      webhookUrl: url,
      fetchFn,
      sleepFn: async (ms) => {
        sleeps.push(ms);
      },
    });
    expect(sleeps).toEqual([2000]);
  });

  it("treats a 200 with a malformed body as a permanent failure", async () => {
    const fetchFn = vi.fn(async () => new Response("garbage", { status: 200 }));
    const err = await sendToSlack(payload, {
      webhookUrl: url,
      fetchFn,
      sleepFn: async () => {},
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SlackDeliveryError);
    expect((err as SlackDeliveryError).retryable).toBe(false);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("retries timeout errors", async () => {
    const timeoutError = new Error("timed out");
    timeoutError.name = "TimeoutError";
    const fetchFn = vi
      .fn()
      .mockRejectedValueOnce(timeoutError)
      .mockResolvedValueOnce(response(200));
    await sendToSlack(payload, { webhookUrl: url, fetchFn, sleepFn: async () => {} });
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it("retries network errors up to the bound, then fails", async () => {
    const fetchFn = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    const err = await sendToSlack(payload, {
      webhookUrl: url,
      fetchFn,
      sleepFn: async () => {},
      maxRetries: 2,
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SlackDeliveryError);
    expect((err as SlackDeliveryError).retryable).toBe(true);
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });
});

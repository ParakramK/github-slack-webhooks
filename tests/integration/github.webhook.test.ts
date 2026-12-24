import { createHmac } from "node:crypto";

import { afterAll, describe, expect, it } from "vitest";

import { buildApp } from "../../src/app.js";
import { loadEnv } from "../../src/config/env.js";

const SECRET = "test-secret";

function sign(body: string | Buffer, secret = SECRET): string {
  return `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
}

function env(overrides: Record<string, string> = {}) {
  return loadEnv({
    NODE_ENV: "test",
    GITHUB_WEBHOOK_SECRET: SECRET,
    SLACK_WEBHOOK_URL: "https://hooks.slack.com/services/T1/B1/xxxx",
    ...overrides,
  });
}

const sentPayloads: unknown[] = [];
const app = await buildApp(env(), {
  sendSlack: async (payload) => {
    sentPayloads.push(payload);
  },
});
const smallApp = await buildApp(env({ GITHUB_WEBHOOK_MAX_BODY_BYTES: "1024" }), {
  sendSlack: async () => {},
});

afterAll(async () => {
  await app.close();
  await smallApp.close();
});

let deliveryCounter = 0;

function post(target: typeof app, body: string | Buffer, headers: Record<string, string> = {}) {
  deliveryCounter += 1;
  return target.inject({
    method: "POST",
    url: "/api/webhooks/github",
    payload: body,
    headers: {
      "content-type": "application/json",
      "x-github-event": "push",
      "x-github-delivery": `delivery-${deliveryCounter}`,
      "x-hub-signature-256": sign(body),
      ...headers,
    },
  });
}

const validPushBody = JSON.stringify({
  ref: "refs/heads/main",
  repository: { full_name: "org/repo", html_url: "https://github.com/org/repo" },
});

describe("POST /api/webhooks/github", () => {
  it("accepts a valid signed delivery", async () => {
    const res = await post(
      app,
      JSON.stringify({
        ref: "refs/heads/main",
        repository: { full_name: "org/repo", html_url: "https://github.com/org/repo" },
      }),
    );
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "accepted" });
  });

  it("delivers a formatted Slack message for accepted events", async () => {
    const before = sentPayloads.length;
    const res = await post(
      app,
      JSON.stringify({
        ref: "refs/heads/main",
        repository: { full_name: "org/repo", html_url: "https://github.com/org/repo" },
      }),
    );
    expect(res.statusCode).toBe(200);
    expect(sentPayloads.length).toBe(before + 1);
  });

  it("returns 502 without leaking details when Slack delivery fails", async () => {
    const failingApp = await buildApp(env(), {
      sendSlack: async () => {
        throw new Error("boom");
      },
    });
    try {
      const res = await post(
        failingApp,
        JSON.stringify({
          ref: "refs/heads/main",
          repository: { full_name: "org/repo", html_url: "https://github.com/org/repo" },
        }),
      );
      expect(res.statusCode).toBe(502);
      expect(res.body).not.toContain("hooks.slack.com");
      expect(res.body).not.toContain("boom");
    } finally {
      await failingApp.close();
    }
  });

  it("rejects missing and invalid signatures with 401", async () => {
    const body = "{}";
    const missing = await post(app, body, { "x-hub-signature-256": "" });
    // Empty header is dropped by inject; send a wrong signature instead.
    const noSig = await app.inject({
      method: "POST",
      url: "/api/webhooks/github",
      payload: body,
      headers: {
        "content-type": "application/json",
        "x-github-event": "push",
        "x-github-delivery": "d1",
      },
    });
    const badSig = await post(app, body, { "x-hub-signature-256": sign(body, "wrong") });
    expect(noSig.statusCode).toBe(401);
    expect(badSig.statusCode).toBe(401);
    expect(missing.statusCode).toBe(401);
  });

  it("rejects invalid JSON and non-object bodies with 400", async () => {
    expect((await post(app, "not json")).statusCode).toBe(400);
    expect((await post(app, '"scalar"')).statusCode).toBe(400);
    expect((await post(app, "[1,2]")).statusCode).toBe(400);
  });

  it("rejects missing event/delivery headers with 400", async () => {
    const body = "{}";
    const noEvent = await app.inject({
      method: "POST",
      url: "/api/webhooks/github",
      payload: body,
      headers: {
        "content-type": "application/json",
        "x-github-delivery": "d1",
        "x-hub-signature-256": sign(body),
      },
    });
    const noDelivery = await app.inject({
      method: "POST",
      url: "/api/webhooks/github",
      payload: body,
      headers: {
        "content-type": "application/json",
        "x-github-event": "push",
        "x-hub-signature-256": sign(body),
      },
    });
    expect(noEvent.statusCode).toBe(400);
    expect(noDelivery.statusCode).toBe(400);
  });

  it("rejects non-POST methods with 405", async () => {
    for (const method of ["GET", "PUT", "DELETE"] as const) {
      const res = await app.inject({ method, url: "/api/webhooks/github" });
      expect(res.statusCode).toBe(405);
    }
  });

  it("ignores unknown events and malformed known-event payloads with 200", async () => {
    const ping = await app.inject({
      method: "POST",
      url: "/api/webhooks/github",
      payload: JSON.stringify({ zen: "hi" }),
      headers: {
        "content-type": "application/json",
        "x-github-event": "ping",
        "x-github-delivery": "d-ping",
        "x-hub-signature-256": sign(JSON.stringify({ zen: "hi" })),
      },
    });
    expect(ping.statusCode).toBe(200);
    expect(ping.json()).toEqual({ status: "ignored" });

    const malformedPush = await post(app, JSON.stringify({ ref: "refs/heads/main" }));
    expect(malformedPush.statusCode).toBe(200);
    expect(malformedPush.json()).toEqual({ status: "ignored" });
  });

  it("deduplicates repeated deliveries", async () => {
    const headers = { "x-github-delivery": "dedup-1" };
    const first = await post(app, validPushBody, headers);
    const second = await post(app, validPushBody, headers);
    expect(first.json()).toEqual({ status: "accepted" });
    expect(second.json()).toEqual({ status: "duplicate" });
  });

  it("sends Slack only once for concurrent duplicate deliveries", async () => {
    const before = sentPayloads.length;
    const headers = { "x-github-delivery": "dedup-concurrent-1" };
    const [a, b] = await Promise.all([
      post(app, validPushBody, headers),
      post(app, validPushBody, headers),
    ]);
    const statuses = [a.json().status, b.json().status].sort();
    expect(statuses).toEqual(["accepted", "duplicate"]);
    expect(sentPayloads.length).toBe(before + 1);
  });

  it("does not mark deliveries processed when Slack delivery fails", async () => {
    let failSlack = true;
    let calls = 0;
    const retryApp = await buildApp(env(), {
      sendSlack: async () => {
        calls += 1;
        if (failSlack) throw new Error("slack down");
      },
    });
    try {
      const headers = { "x-github-delivery": "dedup-retry-1" };
      const first = await post(retryApp, validPushBody, headers);
      expect(first.statusCode).toBe(502);
      failSlack = false;
      const second = await post(retryApp, validPushBody, headers);
      expect(second.json()).toEqual({ status: "accepted" });
      expect(calls).toBe(2);
    } finally {
      await retryApp.close();
    }
  });

  it("delivers a merged pull request end to end", async () => {
    const before = sentPayloads.length;
    const body = JSON.stringify({
      action: "closed",
      number: 142,
      pull_request: {
        title: "Add backup encryption",
        html_url: "https://github.com/org/repo/pull/142",
        merged: true,
        user: { login: "developer" },
        head: { ref: "feature/backup-encryption" },
        base: { ref: "main" },
      },
      repository: { full_name: "org/repo", html_url: "https://github.com/org/repo" },
    });
    const res = await post(app, body, { "x-github-event": "pull_request" });
    expect(res.json()).toEqual({ status: "accepted" });
    expect(JSON.stringify(sentPayloads[before])).toContain("Pull Request Merged");
    expect(JSON.stringify(sentPayloads[before])).toContain("feature/backup-encryption");
  });

  it("ignores unsupported actions end to end without calling Slack", async () => {
    const before = sentPayloads.length;
    const body = JSON.stringify({ action: "synchronize" });
    const res = await post(app, body, { "x-github-event": "pull_request" });
    expect(res.json()).toEqual({ status: "ignored" });
    expect(sentPayloads.length).toBe(before);
  });

  it("rejects oversized payloads with 413", async () => {
    const big = JSON.stringify({ data: "x".repeat(4096) });
    const res = await post(smallApp, big);
    expect(res.statusCode).toBe(413);
    expect(res.json().error.code).toBe("payload_too_large");
  });
});

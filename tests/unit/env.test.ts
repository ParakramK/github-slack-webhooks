import { describe, expect, it } from "vitest";

import { loadEnv } from "../../src/config/env.js";

const valid = {
  GITHUB_WEBHOOK_SECRET: "test-secret",
  SLACK_WEBHOOK_URL: "https://hooks.slack.com/services/T1/B1/xxxx",
};

describe("loadEnv", () => {
  it("applies defaults", () => {
    const env = loadEnv({ ...valid });
    expect(env.PORT).toBe(3000);
    expect(env.GITHUB_WEBHOOK_MAX_BODY_BYTES).toBe(1_048_576);
    expect(env.NODE_ENV).toBe("development");
  });

  it("rejects missing secrets without leaking values", () => {
    expect(() => loadEnv({ SLACK_WEBHOOK_URL: valid.SLACK_WEBHOOK_URL })).toThrow(
      /GITHUB_WEBHOOK_SECRET/,
    );
  });

  it("requires Upstash variables together, and requires them in production", () => {
    expect(() => loadEnv({ ...valid, UPSTASH_REDIS_REST_URL: "https://x.upstash.io" })).toThrow(
      /UPSTASH_REDIS_REST_URL/,
    );
    expect(() => loadEnv({ ...valid, NODE_ENV: "production" })).toThrow(/UPSTASH_REDIS_REST_URL/);
    const prod = loadEnv({
      ...valid,
      NODE_ENV: "production",
      UPSTASH_REDIS_REST_URL: "https://x.upstash.io",
      UPSTASH_REDIS_REST_TOKEN: "t",
    });
    expect(prod.UPSTASH_REDIS_REST_TOKEN).toBe("t");
    const viaAlias = loadEnv({
      ...valid,
      NODE_ENV: "production",
      KV_REST_API_URL: "https://x.upstash.io",
      KV_REST_API_TOKEN: "t2",
    });
    expect(viaAlias.UPSTASH_REDIS_REST_URL).toBe("https://x.upstash.io");
    expect(viaAlias.UPSTASH_REDIS_REST_TOKEN).toBe("t2");
    expect(() =>
      loadEnv({
        ...valid,
        UPSTASH_REDIS_REST_URL: "http://x.upstash.io",
        UPSTASH_REDIS_REST_TOKEN: "t",
      }),
    ).toThrow(/UPSTASH_REDIS_REST_URL/);
  });

  it("rejects non-Slack or non-HTTPS webhook URLs", () => {
    for (const url of ["http://hooks.slack.com/x", "https://evil.example.com/x"]) {
      expect(() => loadEnv({ GITHUB_WEBHOOK_SECRET: "s", SLACK_WEBHOOK_URL: url })).toThrow(
        /SLACK_WEBHOOK_URL/,
      );
    }
  });
});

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

  it("rejects non-Slack or non-HTTPS webhook URLs", () => {
    for (const url of ["http://hooks.slack.com/x", "https://evil.example.com/x"]) {
      expect(() => loadEnv({ GITHUB_WEBHOOK_SECRET: "s", SLACK_WEBHOOK_URL: url })).toThrow(
        /SLACK_WEBHOOK_URL/,
      );
    }
  });
});

import { createHmac } from "node:crypto";
import { Writable } from "node:stream";

import { describe, expect, it, vi } from "vitest";

import { buildApp } from "../../src/app.js";
import { loadEnv } from "../../src/config/env.js";

const SECRET = "test-secret-value";

describe("log redaction", () => {
  it("never logs secrets, signatures, or the Slack webhook URL", async () => {
    const chunks: string[] = [];
    const collect = new Writable({
      write(chunk, _encoding, callback) {
        chunks.push(chunk.toString());
        callback();
      },
    });
    const app = await buildApp(
      loadEnv({
        NODE_ENV: "development",
        LOG_LEVEL: "info",
        GITHUB_WEBHOOK_SECRET: SECRET,
        SLACK_WEBHOOK_URL: "https://hooks.slack.com/services/T1/B1/secret-token-x",
      }),
      { sendSlack: async () => {}, logStream: collect },
    );
    try {
      const body = JSON.stringify({
        ref: "refs/heads/main",
        repository: { full_name: "org/repo", html_url: "https://github.com/org/repo" },
      });
      const signature = `sha256=${createHmac("sha256", SECRET).update(body).digest("hex")}`;
      const res = await app.inject({
        method: "POST",
        url: "/api/webhooks/github",
        payload: body,
        headers: {
          "content-type": "application/json",
          "x-github-event": "push",
          "x-github-delivery": "redaction-check-1",
          "x-hub-signature-256": signature,
        },
      });
      expect(res.statusCode).toBe(200);
      await vi.waitFor(() => expect(chunks.join("")).toContain("redaction-check-1"));
      const logs = chunks.join("");
      expect(logs).not.toContain(SECRET);
      expect(logs).not.toContain(signature);
      expect(logs).not.toContain("secret-token-x");
      expect(logs).not.toContain("hooks.slack.com");
    } finally {
      await app.close();
    }
  });
});

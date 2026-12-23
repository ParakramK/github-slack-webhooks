import { afterAll, describe, expect, it } from "vitest";

import { buildApp } from "../../src/app.js";
import { loadEnv } from "../../src/config/env.js";

const app = await buildApp(
  loadEnv({
    NODE_ENV: "test",
    GITHUB_WEBHOOK_SECRET: "test-secret",
    SLACK_WEBHOOK_URL: "https://hooks.slack.com/services/T1/B1/xxxx",
  }),
);

afterAll(async () => {
  await app.close();
});

describe("GET /api/health", () => {
  it("returns ok", async () => {
    const res = await app.inject({ method: "GET", url: "/api/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "ok" });
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["cache-control"]).toBe("no-store");
  });
});

import { describe, expect, it, vi } from "vitest";

import { createUpstashDeliveryStore } from "../../src/modules/delivery/upstash.delivery.store.js";

describe("createUpstashDeliveryStore", () => {
  it("checks existence and marks with NX + 7 day expiry", async () => {
    const data = new Map<string, string>();
    const set = vi.fn(async (key: string, value: string, options: { ex: number; nx: true }) => {
      if (options.nx && data.has(key)) return null;
      data.set(key, value);
      return "OK";
    });
    const redis = {
      get: async (key: string) => data.get(key) ?? null,
      set,
    };
    const store = createUpstashDeliveryStore(redis);

    expect(await store.has("d1")).toBe(false);
    await store.markProcessed("d1");
    expect(set).toHaveBeenCalledWith("github-delivery:d1", "1", { ex: 604800, nx: true });
    expect(await store.has("d1")).toBe(true);
  });
});

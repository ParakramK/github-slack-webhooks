import { describe, expect, it } from "vitest";

import { createInMemoryDeliveryStore } from "../../src/modules/delivery/delivery.store.js";

describe("createInMemoryDeliveryStore", () => {
  it("tracks processed delivery IDs", async () => {
    const store = createInMemoryDeliveryStore();
    expect(await store.has("d1")).toBe(false);
    await store.markProcessed("d1");
    expect(await store.has("d1")).toBe(true);
    expect(await store.has("d2")).toBe(false);
  });
});

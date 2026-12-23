import type { DeliveryStore } from "./delivery.store.js";

export interface UpstashRedisLike {
  get(key: string): Promise<unknown>;
  set(key: string, value: string, options: { ex: number; nx: true }): Promise<unknown>;
}

const DELIVERY_TTL_SECONDS = 7 * 24 * 60 * 60;

function keyFor(deliveryId: string): string {
  return `github-delivery:${deliveryId}`;
}

/** Durable cross-instance store backed by Upstash Redis (REST). */
export function createUpstashDeliveryStore(redis: UpstashRedisLike): DeliveryStore {
  return {
    async has(deliveryId: string): Promise<boolean> {
      return (await redis.get(keyFor(deliveryId))) !== null;
    },
    async markProcessed(deliveryId: string): Promise<void> {
      await redis.set(keyFor(deliveryId), "1", { ex: DELIVERY_TTL_SECONDS, nx: true });
    },
  };
}

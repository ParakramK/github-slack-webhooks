export interface DeliveryStore {
  has(deliveryId: string): Promise<boolean>;
  markProcessed(deliveryId: string): Promise<void>;
}

// Local development and tests only. Vercel functions are stateless and may run
// concurrently in separate instances, so this provides no production guarantee.
// Production needs a durable store (for example PostgreSQL) with a unique
// constraint on the delivery ID, claimed atomically before delivery.
export function createInMemoryDeliveryStore(): DeliveryStore {
  const processed = new Set<string>();
  return {
    async has(deliveryId: string): Promise<boolean> {
      return processed.has(deliveryId);
    },
    async markProcessed(deliveryId: string): Promise<void> {
      processed.add(deliveryId);
    },
  };
}

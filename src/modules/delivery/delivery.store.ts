export interface DeliveryStore {
  has(deliveryId: string): Promise<boolean>;
  markProcessed(deliveryId: string): Promise<void>;
}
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

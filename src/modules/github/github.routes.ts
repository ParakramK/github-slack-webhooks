import type { FastifyInstance, FastifyReply } from "fastify";

import type { DeliveryStore } from "../delivery/delivery.store.js";
import { normalizeGitHubEvent } from "../events/event.normalizer.js";
import { processEvent } from "../events/event.processor.js";
import type { SlackSender } from "../slack/slack.types.js";
import { verifyGitHubSignature } from "./github.signature.js";

export interface GithubRoutesOptions {
  secret: string;
  maxBodyBytes: number;
  sendSlack: SlackSender;
  deliveryStore: DeliveryStore;
}

function sendError(reply: FastifyReply, status: number, code: string, message: string) {
  return reply.code(status).send({ error: { code, message } });
}

function headerString(value: string | string[] | undefined): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

export async function githubRoutes(
  app: FastifyInstance,
  options: GithubRoutesOptions,
): Promise<void> {
  // Capture the exact raw bytes for signature verification before any parsing.
  app.addContentTypeParser(
    "application/json",
    { parseAs: "buffer", bodyLimit: options.maxBodyBytes },
    (_req, body, done) => {
      done(null, body);
    },
  );

  const deliveryLocks = new Map<string, Promise<void>>();
  async function runSerialized<T>(deliveryId: string, fn: () => Promise<T>): Promise<T> {
    const previous = deliveryLocks.get(deliveryId) ?? Promise.resolve();
    const result = previous.then(fn, fn);
    const settled = result.then(
      () => undefined,
      () => undefined,
    );
    deliveryLocks.set(deliveryId, settled);
    try {
      return await result;
    } finally {
      if (deliveryLocks.get(deliveryId) === settled) deliveryLocks.delete(deliveryId);
    }
  }

  app.all("/api/webhooks/github", async (req, reply) => {
    if (req.method !== "POST") {
      reply.header("Allow", "POST");
      return sendError(reply, 405, "method_not_allowed", "Only POST is supported.");
    }

    const rawBody = req.body as Buffer;
    const signature = headerString(req.headers["x-hub-signature-256"]);
    if (!verifyGitHubSignature(rawBody, options.secret, signature)) {
      return sendError(reply, 401, "invalid_signature", "Invalid webhook signature.");
    }

    const event = headerString(req.headers["x-github-event"]);
    const deliveryId = headerString(req.headers["x-github-delivery"]);
    if (event === undefined || deliveryId === undefined) {
      return sendError(reply, 400, "malformed_request", "Missing required GitHub webhook headers.");
    }

    let payload: unknown;
    try {
      payload = JSON.parse(rawBody.toString("utf8"));
    } catch {
      return sendError(reply, 400, "malformed_request", "Request body is not valid JSON.");
    }
    if (payload === null || typeof payload !== "object" || Array.isArray(payload)) {
      return sendError(reply, 400, "malformed_request", "Request body must be a JSON object.");
    }

    const normalized = normalizeGitHubEvent(event, payload);

    // Serialize deliveries with the same ID in this process so concurrent
    // duplicates cannot both pass the dedup check. Cross-instance safety
    // requires the durable store to claim IDs atomically (see delivery.store.ts).
    const outcome = await runSerialized(deliveryId, async () => {
      if (await options.deliveryStore.has(deliveryId)) {
        req.log.info({ deliveryId, event }, "github webhook duplicate ignored");
        return { type: "duplicate" } as const;
      }

      if (normalized === null) {
        await options.deliveryStore.markProcessed(deliveryId);
        req.log.info({ deliveryId, event }, "github webhook ignored");
        return { type: "ignored" } as const;
      }

      try {
        await processEvent(normalized, options.sendSlack);
      } catch (err) {
        const status =
          err !== null && typeof err === "object" && "status" in err
            ? (err as { status: unknown }).status
            : null;
        req.log.error({ deliveryId, slackStatus: status }, "slack delivery failed");
        return { type: "slack_failed" } as const;
      }

      try {
        await options.deliveryStore.markProcessed(deliveryId);
      } catch {
        // Slack already succeeded; a 500 here would cause a redelivery and a
        // duplicate message, so accept and surface the store failure in logs.
        req.log.error({ deliveryId }, "failed to mark delivery processed");
      }

      req.log.info(
        { deliveryId, event, kind: normalized.kind, action: normalized.action },
        "github webhook accepted",
      );
      return { type: "accepted" } as const;
    });

    if (outcome.type === "slack_failed") {
      return sendError(
        reply,
        502,
        "slack_delivery_failed",
        "Failed to deliver notification to Slack.",
      );
    }
    return reply.code(200).send({ status: outcome.type });
  });
}

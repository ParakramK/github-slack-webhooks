import Fastify, { type FastifyInstance } from "fastify";

import { loadEnv, type Env } from "./config/env.js";
import {
  createInMemoryDeliveryStore,
  type DeliveryStore,
} from "./modules/delivery/delivery.store.js";
import { githubRoutes } from "./modules/github/github.routes.js";
import { healthRoutes } from "./modules/health/health.routes.js";
import { sendToSlack } from "./modules/slack/slack.client.js";
import type { SlackSender } from "./modules/slack/slack.types.js";

export interface BuildAppOptions {
  sendSlack?: SlackSender;
  deliveryStore?: DeliveryStore;
}

export async function buildApp(
  env: Env = loadEnv(),
  overrides: BuildAppOptions = {},
): Promise<FastifyInstance> {
  const app = Fastify({
    logger:
      env.NODE_ENV === "test"
        ? false
        : {
            level: env.LOG_LEVEL,
            // Never log credentials or webhook URLs.
            redact: ["req.headers.authorization", "req.headers.cookie"],
            serializers: {
              // Fastify's default req serializer includes headers; keep it minimal.
              req: (req) => ({ method: req.method, url: req.url }),
            },
          },
  });

  app.setErrorHandler((error, req, reply) => {
    const code =
      error !== null && typeof error === "object" && "code" in error ? String(error.code) : "";
    if (code === "FST_ERR_CTP_BODY_TOO_LARGE") {
      return reply
        .code(413)
        .send({ error: { code: "payload_too_large", message: "Request body too large." } });
    }
    if (code === "FST_ERR_CTP_INVALID_MEDIA_TYPE") {
      return reply
        .code(415)
        .send({ error: { code: "unsupported_media_type", message: "Expected application/json." } });
    }
    req.log.error(error);
    return reply
      .code(500)
      .send({ error: { code: "internal_error", message: "Internal server error." } });
  });

  await app.register(healthRoutes);
  const sendSlack: SlackSender =
    overrides.sendSlack ??
    ((payload) =>
      sendToSlack(payload, {
        webhookUrl: env.SLACK_WEBHOOK_URL,
        timeoutMs: env.SLACK_TIMEOUT_MS,
      }));

  const deliveryStore = overrides.deliveryStore ?? createInMemoryDeliveryStore();
  if (overrides.deliveryStore === undefined && env.NODE_ENV === "production") {
    app.log.warn("using in-memory delivery store: no production deduplication guarantee");
  }

  await app.register(githubRoutes, {
    secret: env.GITHUB_WEBHOOK_SECRET,
    maxBodyBytes: env.GITHUB_WEBHOOK_MAX_BODY_BYTES,
    sendSlack,
    deliveryStore,
  });
  return app;
}

import Fastify, { type FastifyInstance } from "fastify";

import { loadEnv, type Env } from "./config/env.js";
import { healthRoutes } from "./modules/health/health.routes.js";

export async function buildApp(env: Env = loadEnv()): Promise<FastifyInstance> {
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

  await app.register(healthRoutes);
  return app;
}

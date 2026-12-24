import { z } from "zod";

const httpsUrl = z
  .string()
  .url()
  .refine((value) => new URL(value).protocol === "https:", "URL must use https");

const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    LOG_LEVEL: z
      .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
      .default("info"),
    // Required in every environment: no insecure fallback secrets.
    GITHUB_WEBHOOK_SECRET: z.string().min(1),
    GITHUB_WEBHOOK_MAX_BODY_BYTES: z.coerce
      .number()
      .int()
      .min(1024)
      .max(10_485_760)
      .default(1_048_576),
    SLACK_TIMEOUT_MS: z.coerce.number().int().min(100).max(30_000).default(5_000),
    SLACK_WEBHOOK_URL: z
      .string()
      .url()
      .refine((value) => {
        const url = new URL(value);
        return url.protocol === "https:" && url.hostname === "hooks.slack.com";
      }, "SLACK_WEBHOOK_URL must be an https://hooks.slack.com URL"),
    REQUEST_TIMEOUT_MS: z.coerce.number().int().min(1_000).max(120_000).default(30_000),
    // Optional locally (in-memory store); required in production, see superRefine.
    // KV_REST_API_* are the aliases the Vercel Marketplace Upstash integration sets.
    UPSTASH_REDIS_REST_URL: httpsUrl.optional(),
    UPSTASH_REDIS_REST_TOKEN: z.string().min(1).optional(),
    KV_REST_API_URL: httpsUrl.optional(),
    KV_REST_API_TOKEN: z.string().min(1).optional(),
  })
  .superRefine((value, ctx) => {
    const url = value.UPSTASH_REDIS_REST_URL ?? value.KV_REST_API_URL;
    const token = value.UPSTASH_REDIS_REST_TOKEN ?? value.KV_REST_API_TOKEN;
    if ((url === undefined) !== (token === undefined)) {
      ctx.addIssue({
        code: "custom",
        path: ["UPSTASH_REDIS_REST_URL"],
        message: "UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN must be set together",
      });
    }
    if (value.NODE_ENV === "production" && (url === undefined || token === undefined)) {
      ctx.addIssue({
        code: "custom",
        path: ["UPSTASH_REDIS_REST_URL"],
        message: "UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are required in production",
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    // Field names only — never log secret values.
    const fields = parsed.error.issues.map((issue) => issue.path.join(".")).join(", ");
    throw new Error(`Invalid environment configuration: ${fields}`);
  }
  const data = parsed.data;
  data.UPSTASH_REDIS_REST_URL ??= data.KV_REST_API_URL;
  data.UPSTASH_REDIS_REST_TOKEN ??= data.KV_REST_API_TOKEN;
  return data;
}

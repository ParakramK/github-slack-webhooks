import { createHmac, timingSafeEqual } from "node:crypto";

const SIGNATURE_PATTERN = /^sha256=([0-9a-f]{64})$/i;

/** Verifies a GitHub `X-Hub-Signature-256` header against the exact raw body bytes. */
export function verifyGitHubSignature(
  rawBody: Buffer,
  secret: string,
  signatureHeader: string | undefined,
): boolean {
  if (signatureHeader === undefined) return false;
  const match = SIGNATURE_PATTERN.exec(signatureHeader);
  if (match === null) return false;

  const expected = createHmac("sha256", secret).update(rawBody).digest();
  const actual = Buffer.from(match[1] as string, "hex");
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(expected, actual);
}

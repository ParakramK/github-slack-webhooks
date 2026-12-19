import { createHmac } from "node:crypto";

import { describe, expect, it } from "vitest";

import { verifyGitHubSignature } from "../../src/modules/github/github.signature.js";

const SECRET = "test-secret";

function sign(body: Buffer, secret = SECRET): string {
  return `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
}

describe("verifyGitHubSignature", () => {
  it("accepts a valid signature", () => {
    const body = Buffer.from('{"a":1}');
    expect(verifyGitHubSignature(body, SECRET, sign(body))).toBe(true);
  });

  it("rejects missing, malformed, and wrong-secret signatures", () => {
    const body = Buffer.from('{"a":1}');
    expect(verifyGitHubSignature(body, SECRET, undefined)).toBe(false);
    expect(verifyGitHubSignature(body, SECRET, "")).toBe(false);
    expect(verifyGitHubSignature(body, SECRET, "abc")).toBe(false);
    expect(verifyGitHubSignature(body, SECRET, `sha256=${"z".repeat(64)}`)).toBe(false);
    expect(verifyGitHubSignature(body, SECRET, `sha256=${"a".repeat(63)}`)).toBe(false);
    expect(verifyGitHubSignature(body, SECRET, sign(body, "other-secret"))).toBe(false);
  });

  it("rejects a tampered body and accepts unicode payloads", () => {
    const body = Buffer.from('{"msg":"héllo 🚀"}', "utf8");
    expect(verifyGitHubSignature(body, SECRET, sign(body))).toBe(true);
    const tampered = Buffer.from('{"msg":"héllo 🚀 tampered"}', "utf8");
    expect(verifyGitHubSignature(tampered, SECRET, sign(body))).toBe(false);
  });
});

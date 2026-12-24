import { readFile } from "node:fs/promises";

import { describe, expect, it } from "vitest";

import { normalizeGitHubEvent } from "../../src/modules/events/event.normalizer.js";

async function fixture(name: string): Promise<unknown> {
  const url = new URL(`../fixtures/${name}.json`, import.meta.url);
  return JSON.parse(await readFile(url, "utf8")) as unknown;
}

describe("example payload fixtures", () => {
  it("normalizes every fixture", async () => {
    const cases = [
      ["push", "push"],
      ["pull-request", "pull_request"],
      ["issue", "issues"],
      ["release", "release"],
      ["workflow-run", "workflow_run"],
    ] as const;
    for (const [file, eventType] of cases) {
      const event = normalizeGitHubEvent(eventType, await fixture(file));
      expect(event, file).not.toBeNull();
    }
  });

  it("maps the merged PR fixture to the merged action", async () => {
    const event = normalizeGitHubEvent("pull_request", await fixture("pull-request"));
    expect(event).toMatchObject({ kind: "pull_request", action: "merged", number: 142 });
  });
});

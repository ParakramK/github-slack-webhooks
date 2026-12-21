import { describe, expect, it } from "vitest";

import { formatSlackMessage } from "../../src/modules/slack/slack.formatter.js";

const repository = {
  fullName: "organization/api-service",
  url: "https://github.com/organization/api-service",
};

describe("formatSlackMessage", () => {
  it("formats a merged pull request like the spec example", () => {
    const payload = formatSlackMessage({
      kind: "pull_request",
      action: "merged",
      repository,
      number: 142,
      title: "Add backup encryption",
      author: "developer",
      sourceBranch: "feature/backup-encryption",
      targetBranch: "main",
      url: "https://github.com/organization/api-service/pull/142",
    });
    expect(payload.text).toContain("Pull Request Merged");
    const json = JSON.stringify(payload.blocks);
    expect(json).toContain("organization/api-service");
    expect(json).toContain("#142: Add backup encryption");
    expect(json).toContain("feature/backup-encryption");
    expect(json).toContain("View Pull Request");
  });

  it("escapes untrusted text and truncates long values", () => {
    const payload = formatSlackMessage({
      kind: "pull_request",
      action: "opened",
      repository,
      number: 1,
      title: `<script>& ${"x".repeat(300)}`,
      author: "dev",
      sourceBranch: "a",
      targetBranch: "main",
      url: "https://github.com/organization/api-service/pull/1",
    });
    const json = JSON.stringify(payload.blocks);
    expect(json).not.toContain("<script>");
    expect(json).toContain("&lt;script&gt;&amp;");
    expect(payload.text.length).toBeLessThan(300);
  });

  it("shows at most 5 commits and notes the remainder", () => {
    const commits = Array.from({ length: 8 }, (_, i) => ({
      id: `id${i}`,
      message: `commit ${i}\nbody`,
      url: "https://github.com/organization/api-service/commit/x",
    }));
    const payload = formatSlackMessage({
      kind: "push",
      action: "pushed",
      repository,
      branch: "main",
      pusher: "dev",
      commits,
      compareUrl: null,
    });
    const json = JSON.stringify(payload.blocks);
    expect(json).toContain("commit 4");
    expect(json).not.toContain("commit 5");
    expect(json).toContain("and 3 more");
  });
});

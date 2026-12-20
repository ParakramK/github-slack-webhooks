import { describe, expect, it } from "vitest";

import { normalizeGitHubEvent } from "../../src/modules/events/event.normalizer.js";

const repository = { full_name: "org/api-service", html_url: "https://github.com/org/api-service" };

describe("normalizeGitHubEvent", () => {
  it("normalizes a push event", () => {
    const event = normalizeGitHubEvent("push", {
      ref: "refs/heads/feature/backup",
      pusher: { name: "developer" },
      compare: "https://github.com/org/api-service/compare/a...b",
      commits: [{ id: "abc", message: "add backup", url: "https://github.com/x/abc" }],
      repository,
    });
    expect(event).toEqual({
      kind: "push",
      action: "pushed",
      repository: { fullName: "org/api-service", url: "https://github.com/org/api-service" },
      branch: "feature/backup",
      pusher: "developer",
      commits: [{ id: "abc", message: "add backup", url: "https://github.com/x/abc" }],
      compareUrl: "https://github.com/org/api-service/compare/a...b",
    });
  });

  it("normalizes pull request opened and merged", () => {
    const base = {
      number: 142,
      pull_request: {
        title: "Add backup encryption",
        html_url: "https://github.com/org/api-service/pull/142",
        user: { login: "developer" },
        head: { ref: "feature/backup-encryption" },
        base: { ref: "main" },
      },
      repository,
    };
    const opened = normalizeGitHubEvent("pull_request", { ...base, action: "opened" });
    expect(opened).toMatchObject({ kind: "pull_request", action: "opened", number: 142 });

    const merged = normalizeGitHubEvent("pull_request", {
      ...base,
      action: "closed",
      pull_request: { ...base.pull_request, merged: true },
    });
    expect(merged).toMatchObject({ action: "merged", author: "developer" });
  });

  it("normalizes issues, releases, and workflow runs", () => {
    const issue = normalizeGitHubEvent("issues", {
      action: "labeled",
      issue: {
        number: 7,
        title: "Bug",
        html_url: "https://github.com/org/api-service/issues/7",
        user: { login: "reporter" },
        assignees: [{ login: "dev1" }],
        labels: [{ name: "bug" }],
      },
      repository,
    });
    expect(issue).toMatchObject({
      kind: "issues",
      action: "labeled",
      assignees: ["dev1"],
      labels: ["bug"],
    });

    const release = normalizeGitHubEvent("release", {
      action: "published",
      release: {
        name: "v1.2.0",
        tag_name: "v1.2.0",
        html_url: "https://github.com/org/api-service/releases/v1.2.0",
        body: "Changes",
        author: { login: "maintainer" },
      },
      repository,
    });
    expect(release).toMatchObject({ kind: "release", action: "published", tag: "v1.2.0" });

    const run = normalizeGitHubEvent("workflow_run", {
      action: "completed",
      workflow_run: {
        name: "CI",
        head_branch: "main",
        head_sha: "deadbeef",
        conclusion: "success",
        status: "completed",
        html_url: "https://github.com/org/api-service/actions/runs/1",
      },
      repository,
    });
    expect(run).toMatchObject({ kind: "workflow_run", conclusion: "success", headSha: "deadbeef" });
  });

  it("returns null for unknown events, unsupported actions, and malformed payloads", () => {
    expect(normalizeGitHubEvent("ping", { zen: "hi" })).toBeNull();
    expect(normalizeGitHubEvent("pull_request", { action: "synchronize", repository })).toBeNull();
    expect(normalizeGitHubEvent("push", { ref: "refs/heads/main" })).toBeNull();
    expect(normalizeGitHubEvent("push", null)).toBeNull();
  });
});

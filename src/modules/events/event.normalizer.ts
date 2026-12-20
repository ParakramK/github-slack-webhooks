import { z } from "zod";

import type { NormalizedEvent, RepositoryRef } from "./event.types.js";

const repositorySchema = z.object({
  full_name: z.string(),
  html_url: z.string(),
});

const userSchema = z.object({ login: z.string() });

function toRepository(repo: z.infer<typeof repositorySchema>): RepositoryRef {
  return { fullName: repo.full_name, url: repo.html_url };
}

const pushSchema = z.object({
  ref: z.string().optional(),
  pusher: z.object({ name: z.string() }).optional(),
  compare: z.string().optional(),
  commits: z.array(z.object({ id: z.string(), message: z.string(), url: z.string() })).default([]),
  repository: repositorySchema,
});

const pullRequestSchema = z.object({
  action: z.enum([
    "opened",
    "closed",
    "reopened",
    "edited",
    "ready_for_review",
    "converted_to_draft",
  ]),
  number: z.number(),
  pull_request: z.object({
    title: z.string(),
    html_url: z.string(),
    merged: z.boolean().default(false),
    user: userSchema,
    head: z.object({ ref: z.string() }),
    base: z.object({ ref: z.string() }),
  }),
  repository: repositorySchema,
});

const issueSchema = z.object({
  action: z.enum(["opened", "closed", "reopened", "assigned", "unassigned", "labeled", "deleted"]),
  issue: z.object({
    number: z.number(),
    title: z.string(),
    html_url: z.string(),
    user: userSchema,
    assignees: z.array(userSchema).default([]),
    labels: z.array(z.object({ name: z.string() })).default([]),
  }),
  repository: repositorySchema,
});

const releaseSchema = z.object({
  action: z.enum(["published", "created", "deleted", "prereleased"]),
  release: z.object({
    name: z.string().nullable(),
    tag_name: z.string(),
    html_url: z.string(),
    body: z.string().nullable().optional(),
    author: userSchema,
  }),
  repository: repositorySchema,
});

const workflowRunSchema = z.object({
  action: z.enum(["completed", "requested", "in_progress"]),
  workflow_run: z.object({
    name: z.string(),
    head_branch: z.string().nullable().optional(),
    head_sha: z.string(),
    conclusion: z.string().nullable().optional(),
    status: z.string(),
    html_url: z.string(),
  }),
  repository: repositorySchema,
});

/** Returns null for unknown events, unsupported actions, and malformed payloads. */
export function normalizeGitHubEvent(eventType: string, payload: unknown): NormalizedEvent | null {
  switch (eventType) {
    case "push": {
      const parsed = pushSchema.safeParse(payload);
      if (!parsed.success) return null;
      const { ref } = parsed.data;
      return {
        kind: "push",
        action: "pushed",
        repository: toRepository(parsed.data.repository),
        branch: ref?.startsWith("refs/heads/") ? ref.slice("refs/heads/".length) : null,
        pusher: parsed.data.pusher?.name ?? "unknown",
        commits: parsed.data.commits,
        compareUrl: parsed.data.compare ?? null,
      };
    }
    case "pull_request": {
      const parsed = pullRequestSchema.safeParse(payload);
      if (!parsed.success) return null;
      const pr = parsed.data.pull_request;
      return {
        kind: "pull_request",
        action: parsed.data.action === "closed" && pr.merged ? "merged" : parsed.data.action,
        repository: toRepository(parsed.data.repository),
        number: parsed.data.number,
        title: pr.title,
        author: pr.user.login,
        sourceBranch: pr.head.ref,
        targetBranch: pr.base.ref,
        url: pr.html_url,
      };
    }
    case "issues": {
      const parsed = issueSchema.safeParse(payload);
      if (!parsed.success) return null;
      const issue = parsed.data.issue;
      return {
        kind: "issues",
        action: parsed.data.action,
        repository: toRepository(parsed.data.repository),
        number: issue.number,
        title: issue.title,
        author: issue.user.login,
        assignees: issue.assignees.map((a) => a.login),
        labels: issue.labels.map((l) => l.name),
        url: issue.html_url,
      };
    }
    case "release": {
      const parsed = releaseSchema.safeParse(payload);
      if (!parsed.success) return null;
      const release = parsed.data.release;
      return {
        kind: "release",
        action: parsed.data.action,
        repository: toRepository(parsed.data.repository),
        name: release.name ?? release.tag_name,
        tag: release.tag_name,
        author: release.author.login,
        url: release.html_url,
        description: release.body ?? null,
      };
    }
    case "workflow_run": {
      const parsed = workflowRunSchema.safeParse(payload);
      if (!parsed.success) return null;
      const run = parsed.data.workflow_run;
      return {
        kind: "workflow_run",
        action: parsed.data.action,
        repository: toRepository(parsed.data.repository),
        workflowName: run.name,
        branch: run.head_branch ?? null,
        headSha: run.head_sha,
        conclusion: run.conclusion ?? null,
        status: run.status,
        url: run.html_url,
      };
    }
    default:
      return null;
  }
}

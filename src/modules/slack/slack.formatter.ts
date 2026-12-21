import type { NormalizedEvent } from "../events/event.types.js";
import type { SlackBlock, SlackPayload } from "./slack.types.js";

function escapeMrkdwn(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function esc(text: string, max: number): string {
  return escapeMrkdwn(truncate(text, max));
}

function safeUrl(url: string, fallback: string): string {
  return /^https:\/\/[^\s|<>]+$/.test(url) ? url : fallback;
}

function link(url: string, text: string, max = 100): string {
  return `<${url}|${esc(text, max)}>`;
}

function field(label: string, value: string): { type: "mrkdwn"; text: string } {
  return { type: "mrkdwn", text: `*${label}:*\n${value}` };
}

function button(label: string, url: string): SlackBlock {
  return {
    type: "actions",
    elements: [{ type: "button", text: { type: "plain_text", text: label }, url }],
  };
}

function headingBlock(heading: string): SlackBlock {
  return { type: "section", text: { type: "mrkdwn", text: `*GitHub | ${heading}*` } };
}

const MAX_COMMITS_SHOWN = 5;

export function formatSlackMessage(event: NormalizedEvent): SlackPayload {
  const repo = event.repository;
  const repoLink = link(safeUrl(repo.url, "https://github.com"), repo.fullName);

  switch (event.kind) {
    case "push": {
      const blocks: SlackBlock[] = [
        headingBlock("Push"),
        {
          type: "section",
          fields: [
            field("Repository", repoLink),
            field("Pusher", esc(event.pusher, 100)),
            ...(event.branch !== null ? [field("Branch", esc(event.branch, 200))] : []),
            field("Commits", String(event.commits.length)),
          ],
        },
      ];
      if (event.commits.length > 0) {
        const lines = event.commits.slice(0, MAX_COMMITS_SHOWN).map((commit) => {
          const firstLine = commit.message.split("\n")[0] ?? "";
          return `• ${link(safeUrl(commit.url, repo.url), commit.id.slice(0, 7))} ${esc(firstLine, 120)}`;
        });
        const remaining = event.commits.length - MAX_COMMITS_SHOWN;
        if (remaining > 0) lines.push(`• and ${remaining} more`);
        blocks.push({ type: "section", text: { type: "mrkdwn", text: lines.join("\n") } });
      }
      blocks.push(button("View Commits", safeUrl(event.compareUrl ?? repo.url, repo.url)));
      return {
        text: `GitHub | Push to ${repo.fullName}${event.branch !== null ? ` (${event.branch})` : ""}`,
        blocks,
      };
    }
    case "pull_request": {
      const labels: Record<Extract<NormalizedEvent, { kind: "pull_request" }>["action"], string> = {
        opened: "Pull Request Opened",
        closed: "Pull Request Closed",
        merged: "Pull Request Merged",
        reopened: "Pull Request Reopened",
        edited: "Pull Request Edited",
        ready_for_review: "Pull Request Ready for Review",
        converted_to_draft: "Pull Request Converted to Draft",
      };
      const heading = labels[event.action];
      return {
        text: `GitHub | ${heading} - ${repo.fullName}#${event.number}: ${truncate(event.title, 200)}`,
        blocks: [
          headingBlock(heading),
          {
            type: "section",
            fields: [
              field("Repository", repoLink),
              field(
                "Pull Request",
                link(safeUrl(event.url, repo.url), `#${event.number}: ${event.title}`, 200),
              ),
              field("Author", esc(event.author, 100)),
              field("Branch", `${esc(event.sourceBranch, 200)} → ${esc(event.targetBranch, 200)}`),
            ],
          },
          button("View Pull Request", safeUrl(event.url, repo.url)),
        ],
      };
    }
    case "issues": {
      const labels: Record<Extract<NormalizedEvent, { kind: "issues" }>["action"], string> = {
        opened: "Issue Opened",
        closed: "Issue Closed",
        reopened: "Issue Reopened",
        assigned: "Issue Assigned",
        unassigned: "Issue Unassigned",
        labeled: "Issue Labeled",
        deleted: "Issue Deleted",
      };
      const heading = labels[event.action];
      const fields = [
        field("Repository", repoLink),
        field("Issue", link(safeUrl(event.url, repo.url), `#${event.number}: ${event.title}`, 200)),
        field("Author", esc(event.author, 100)),
      ];
      if (event.assignees.length > 0) {
        fields.push(field("Assignees", esc(event.assignees.join(", "), 200)));
      }
      if (event.labels.length > 0) {
        fields.push(field("Labels", esc(event.labels.join(", "), 200)));
      }
      return {
        text: `GitHub | ${heading} - ${repo.fullName}#${event.number}: ${truncate(event.title, 200)}`,
        blocks: [
          headingBlock(heading),
          { type: "section", fields },
          button("View Issue", safeUrl(event.url, repo.url)),
        ],
      };
    }
    case "release": {
      const labels: Record<Extract<NormalizedEvent, { kind: "release" }>["action"], string> = {
        published: "Release Published",
        created: "Release Created",
        deleted: "Release Deleted",
        prereleased: "Release Prereleased",
      };
      const heading = labels[event.action];
      const fields = [
        field("Repository", repoLink),
        field("Release", link(safeUrl(event.url, repo.url), event.name, 200)),
        field("Tag", esc(event.tag, 100)),
        field("Author", esc(event.author, 100)),
      ];
      const blocks: SlackBlock[] = [headingBlock(heading), { type: "section", fields }];
      if (event.description !== null && event.description.length > 0) {
        blocks.push({
          type: "section",
          text: { type: "mrkdwn", text: esc(event.description, 500) },
        });
      }
      blocks.push(button("View Release", safeUrl(event.url, repo.url)));
      return {
        text: `GitHub | ${heading} - ${repo.fullName} ${truncate(event.tag, 100)}`,
        blocks,
      };
    }
    case "workflow_run": {
      const labels: Record<Extract<NormalizedEvent, { kind: "workflow_run" }>["action"], string> = {
        completed: "Workflow Run Completed",
        requested: "Workflow Run Requested",
        in_progress: "Workflow Run In Progress",
      };
      const heading = labels[event.action];
      const fields = [
        field("Repository", repoLink),
        field("Workflow", esc(event.workflowName, 200)),
        field("Status", esc(event.status, 100)),
      ];
      if (event.conclusion !== null) fields.push(field("Conclusion", esc(event.conclusion, 100)));
      if (event.branch !== null) fields.push(field("Branch", esc(event.branch, 200)));
      fields.push(field("Commit", link(safeUrl(event.url, repo.url), event.headSha.slice(0, 7))));
      return {
        text: `GitHub | ${heading} - ${repo.fullName}: ${truncate(event.workflowName, 200)}`,
        blocks: [
          headingBlock(heading),
          { type: "section", fields },
          button("View Workflow Run", safeUrl(event.url, repo.url)),
        ],
      };
    }
  }
}

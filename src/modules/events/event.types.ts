export interface RepositoryRef {
  fullName: string;
  url: string;
}

export interface CommitRef {
  id: string;
  message: string;
  url: string;
}

export type NormalizedEvent =
  | {
      kind: "push";
      action: "pushed";
      repository: RepositoryRef;
      branch: string | null;
      pusher: string;
      commits: CommitRef[];
      compareUrl: string | null;
    }
  | {
      kind: "pull_request";
      action:
        | "opened"
        | "closed"
        | "merged"
        | "reopened"
        | "edited"
        | "ready_for_review"
        | "converted_to_draft";
      repository: RepositoryRef;
      number: number;
      title: string;
      author: string;
      sourceBranch: string;
      targetBranch: string;
      url: string;
    }
  | {
      kind: "issues";
      action: "opened" | "closed" | "reopened" | "assigned" | "unassigned" | "labeled" | "deleted";
      repository: RepositoryRef;
      number: number;
      title: string;
      author: string;
      assignees: string[];
      labels: string[];
      url: string;
    }
  | {
      kind: "release";
      action: "published" | "created" | "deleted" | "prereleased";
      repository: RepositoryRef;
      name: string;
      tag: string;
      author: string;
      url: string;
      description: string | null;
    }
  | {
      kind: "workflow_run";
      action: "completed" | "requested" | "in_progress";
      repository: RepositoryRef;
      workflowName: string;
      branch: string | null;
      headSha: string;
      conclusion: string | null;
      status: string;
      url: string;
    };

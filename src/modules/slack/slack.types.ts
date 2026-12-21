export type SlackBlock =
  | { type: "section"; text: { type: "mrkdwn"; text: string } }
  | {
      type: "section";
      fields: { type: "mrkdwn"; text: string }[];
    }
  | {
      type: "actions";
      elements: {
        type: "button";
        text: { type: "plain_text"; text: string };
        url: string;
      }[];
    };

export interface SlackPayload {
  text: string;
  blocks: SlackBlock[];
}

export type SlackSender = (payload: SlackPayload) => Promise<void>;

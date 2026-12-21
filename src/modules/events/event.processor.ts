import { formatSlackMessage } from "../slack/slack.formatter.js";
import type { SlackSender } from "../slack/slack.types.js";
import type { NormalizedEvent } from "./event.types.js";

export async function processEvent(event: NormalizedEvent, sendSlack: SlackSender): Promise<void> {
  await sendSlack(formatSlackMessage(event));
}

import { BlockKitProvider, Message, type BlockAction } from "@nkootstra/block-kit";
import type { AnyBlock } from "@slack/types";
import { useState } from "react";
import { tokenize } from "../lib/highlight";

/** 2026-10-01 10:51 UTC, fixed so the server-rendered time matches the hydrated one. */
const TS = 1_790_851_860;

function text(value: string) {
  return {
    type: "rich_text",
    elements: [{ type: "rich_text_section", elements: [{ type: "text", text: value }] }],
  };
}

const BLOCKS = [
  text(
    "The deploy failed at the migration step: it timed out waiting for a lock on the orders table.",
  ),
  {
    type: "task_card",
    task_id: "task_1",
    title: "Read the deploy log",
    status: "complete",
    details: text("Searched 1,204 lines for the first error"),
    output: text("Step 4 of 6 timed out after 300s"),
    sources: [{ type: "url", url: "https://example.com/deploys/1482", text: "Deploy #1482" }],
  },
  {
    type: "context_actions",
    elements: [
      {
        type: "feedback_buttons",
        action_id: "feedback",
        positive_button: {
          text: { type: "plain_text", text: "Good response" },
          accessibility_label: "Good response",
          value: "positive",
        },
        negative_button: {
          text: { type: "plain_text", text: "Bad response" },
          accessibility_label: "Bad response",
          value: "negative",
        },
      },
    ],
  },
  // `task_card` is newer than @slack/types, so it isn't one of its block types yet.
] as unknown as AnyBlock[];

/** An agent's answer with a task card and feedback buttons; a rating prints the action it sends. */
export default function AgentAnswer() {
  const [action, setAction] = useState<BlockAction | null>(null);
  const json = action
    ? JSON.stringify(
        { type: action.type, action_id: action.action_id, value: action.value },
        null,
        2,
      )
    : "";

  return (
    <div className="frame">
      <div className="frame__stage">
        <BlockKitProvider timeZone="UTC" onAction={(a) => setAction(a)}>
          <Message app={{ name: "Deploy agent" }} ts={TS} timeZone="UTC" blocks={BLOCKS} />
        </BlockKitProvider>
      </div>
      <p className="sr-only" role="status">
        {action ? `Feedback ${action.value} sent to onAction, shown below.` : ""}
      </p>
      {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scrollable region must be reachable by keyboard */}
      <pre className="log log--short" tabIndex={0} role="region" aria-label="onAction output">
        <span className="log__title">{action ? "onAction received" : "onAction"}</span>
        {action
          ? tokenize(json).map((tok) => (
              <span key={tok.start} className={`tok-${tok.kind}`}>
                {tok.text}
              </span>
            ))
          : "Rate the answer."}
      </pre>
    </div>
  );
}

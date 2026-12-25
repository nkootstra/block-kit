import type { PlainTextElement } from "@slack/types";
import { type ReactNode, useState } from "react";
import { useBlockKitConfig } from "./context";
import { cutText, type Rest } from "./textLimits";
import { drawEmojiNodes, drawLines, drawTypedEmoji, EMOJI_SIZE } from "./emoji/EmojiText";
import { isEmojiIn } from "./emoji/lookup";
import { trimBreaks } from "./lineBreaks";
import { MrkdwnSpan, nameOf } from "./Mrkdwn";
import { parse, parsePlainTextEmoji } from "./parser";
import { ShowMore } from "./ShowMore";
import { Text, type TextObject } from "./Text";

/** A text of a section in an attachment: past Slack's limits it waits behind a button. */
export function CutText({ text }: { text: TextObject }) {
  const { emoji, resolvers } = useBlockKitConfig();
  const [expanded, setExpanded] = useState(false);
  if (typeof text !== "object" || text === null || typeof text.text !== "string") return null;

  const isEmoji = isEmojiIn(emoji.custom);
  const keepsCharacters = text.type !== "mrkdwn" && text.emoji === false;
  const nodes =
    text.type === "mrkdwn"
      ? parse(text.text, { verbatim: text.verbatim, isEmoji }).children
      : keepsCharacters
        ? [{ type: "text" as const, value: text.text }]
        : parsePlainTextEmoji(trimBreaks(text.text), isEmoji);
  const shown = cutText(nodes, (node) => nameOf(node, resolvers), { lineBreaks: !keepsCharacters });
  if (!shown.cut) return <Text text={text} />;

  return (
    <>
      {expanded ? (
        <Text text={text} />
      ) : text.type === "mrkdwn" ? (
        <MrkdwnSpan text={text.text} nodes={shown.nodes} dir="auto" />
      ) : (
        <span className="sbk-plain-text" dir="auto">
          {drawEmojiNodes(shown.nodes, EMOJI_SIZE, plainDrawer(text))}
        </span>
      )}
      <ShowMore expanded={expanded} onToggle={() => setExpanded(!expanded)} />
    </>
  );
}

const plainDrawer = (text: PlainTextElement) => (value: string) =>
  text.emoji === false ? value : drawLines(value, (line) => drawTypedEmoji(line));

import type { Resolvers } from "../context";
import { formatSlackDate } from "../parser";
import { asObject, asString, objectsIn } from "../payloadValues";
import type { Json } from "../types";

/** What a pill says that stands for something only Slack can look up, as RichText.tsx draws it. */
const PILLS = new Map([
  ["salesforce_data_field", "Record was deleted"],
  ["workflow_mention", "Deleted workflow"],
  ["message_mention", "Private message"],
  ["file", "Hidden file"],
  ["canvas", "Private canvas"],
  ["list_record", "Private list"],
]);

function leafName(el: Json, resolvers: Resolvers, timeZone: string | undefined): string {
  const text = asString(el.text) ?? "";
  switch (el.type) {
    case "text":
    case "tag":
      return text;
    case "emoji": {
      // Slack names an emoji by its shortcode (extra/fidelity/container/rich-text-title).
      const name = asString(el.name);
      return name ? `:${name}:` : "";
    }
    case "link":
    case "work_object_mention":
    case "attachment_mention":
      return text || (asString(el.url) ?? "");
    case "citation":
      return asString(asObject<Json>(el.details)?.display_name) || text || (asString(el.url) ?? "");
    case "user":
    case "canvas_user_mention": {
      const id = asString(el.user_id) ?? "";
      return `@${resolvers.user?.(id) || id}`;
    }
    case "usergroup": {
      const name = resolvers.usergroup?.(asString(el.usergroup_id) ?? "");
      return name ? `@${name}` : "Unavailable user group";
    }
    case "channel": {
      const id = asString(el.channel_id) ?? "";
      const name = resolvers.channel?.(id);
      // A shorter ID isn't one Slack could look up, so it's shown as it is (Mrkdwn.tsx).
      return name ? `#${name}` : id.length >= 9 ? "Private channel" : `#${id}`;
    }
    case "broadcast":
      return `@${asString(el.range) ?? ""}`;
    case "date":
      return (
        formatSlackDate(el.timestamp as number, el.format as string, { timeZone }) ||
        (asString(el.fallback) ?? "")
      );
    case "color":
      return asString(el.value) ?? "";
    default:
      return PILLS.get(asString(el.type) ?? "") ?? "";
  }
}

/**
 * What a `rich_text` object shows, as one line of text to name something by. Empty when it draws
 * nothing. Slack's name is recorded for text and emoji only.
 */
export function richTextName(
  value: Json,
  resolvers: Resolvers,
  timeZone: string | undefined,
): string {
  return objectsIn<Json>(value.elements)
    .map((el) =>
      el.type === "rich_text_list"
        ? richTextName(el, resolvers, timeZone)
        : objectsIn<Json>(el.elements)
            .map((leaf) => leafName(leaf, resolvers, timeZone))
            .join(""),
    )
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

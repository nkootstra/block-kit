import { asString, objectsIn } from "../payloadValues";
import type { Json } from "../types";
import { type Leaf, leafText, type RenderCtx } from "./RichText";

function leafName(el: Json, ctx: RenderCtx): string {
  const text = leafText(el as unknown as Leaf, ctx);
  if (text) return text;
  // What shows no text of its own still has a name.
  switch (el.type) {
    case "emoji": {
      // Slack names an emoji by its shortcode (extra/fidelity/container/rich-text-title).
      const name = asString(el.name);
      return name ? `:${name}:` : "";
    }
    case "user":
    case "canvas_user_mention":
      return `@${asString(el.user_id) ?? ""}`;
    case "usergroup":
      return "Unavailable user group";
    default:
      return "";
  }
}

/**
 * What a `rich_text` object shows, as one line of text to name something by. Empty when it draws
 * nothing. Slack's name is recorded for text and emoji only.
 */
export function richTextName(value: Json, ctx: RenderCtx): string {
  return objectsIn<Json>(value.elements)
    .map((el) =>
      el.type === "rich_text_list"
        ? richTextName(el, ctx)
        : objectsIn<Json>(el.elements)
            .map((leaf) => leafName(leaf, ctx))
            .join(""),
    )
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

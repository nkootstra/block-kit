import type { HomeTabView, MessageProps, ModalView } from "@nkootstra/block-kit";

type AnyBlock = NonNullable<MessageProps["blocks"]>[number];
type Attachments = NonNullable<NonNullable<MessageProps["message"]>["attachments"]>;

export type Payload =
  | { ok: true; surface: "message"; blocks: AnyBlock[]; attachments?: Attachments }
  | { ok: true; surface: "modal" | "home"; view: ModalView | HomeTabView }
  | { ok: false; error: string };

/**
 * Reads a fixture the way the playground's render page does (apps/playground/src/RenderOnly.tsx):
 * a `view` (`type: "modal"` or `"home"`) renders through `<View>` with a fixed id, anything else
 * must be what Block Kit Builder accepts: `{ "blocks": [...] }`, a bare array of blocks, or
 * `{ "attachments": [...] }`. Attachments beside blocks, which that page leaves out as the Builder
 * does, are read too: here both sides are ours, so the whole message can be shown.
 */
export function readPayload(json: string): Payload {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
  const type = value && typeof value === "object" && "type" in value ? value.type : undefined;
  if (type === "modal" || type === "home") {
    return {
      ok: true,
      surface: type,
      view: { id: "V00000000", ...(value as object) } as ModalView | HomeTabView,
    };
  }
  const attachments =
    value && typeof value === "object" && "attachments" in value && Array.isArray(value.attachments)
      ? (value.attachments as Attachments)
      : undefined;
  const blocks = Array.isArray(value)
    ? value
    : value && typeof value === "object" && "blocks" in value
      ? value.blocks
      : attachments && [];
  if (!Array.isArray(blocks))
    return { ok: false, error: 'Expected { "blocks": [...] } or an array' };
  const invalid = blocks.findIndex(
    (b) => !b || typeof b !== "object" || typeof b.type !== "string",
  );
  if (invalid !== -1) return { ok: false, error: `blocks[${invalid}] needs a string "type"` };
  return {
    ok: true,
    surface: "message",
    blocks: blocks as AnyBlock[],
    ...(attachments && { attachments }),
  };
}

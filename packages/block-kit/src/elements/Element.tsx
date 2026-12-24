import { inert } from "../payloadValues";
import type { Json } from "../types";
import { elementComponents } from ".";
import { CanBeDisabled } from "./disabled";
import { Unsupported } from "./Unsupported";

/** Renders any interactive or image element. Unsupported types render a visible placeholder. */
export function Element({ element: elementProp, blockId }: { element: Json; blockId: string }) {
  // `Element` is exported, so an element can arrive without passing through a block.
  const element = inert(elementProp);
  // Own keys only, as in Block: inline because the static-components lint reads `own()` as a
  // component created during render.
  const Component =
    typeof element.type === "string" && Object.hasOwn(elementComponents, element.type)
      ? elementComponents[element.type]
      : undefined;
  if (!Component) return <Unsupported type={element.type} />;
  // An element keeps what the user entered in itself, so one with other IDs has to start fresh: Slack
  // keeps input across an update only where `block_id` and `action_id` stay the same.
  const drawn = (
    <Component
      key={JSON.stringify([blockId, element.action_id])}
      element={element}
      blockId={blockId}
    />
  );
  // Slack has no way to disable an image.
  if (element.type === "image") return drawn;
  return <CanBeDisabled element={element}>{drawn}</CanBeDisabled>;
}

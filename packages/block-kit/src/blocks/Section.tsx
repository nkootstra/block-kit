import { asObject, classModifier, objectsIn } from "../payloadValues";
import type { SectionBlock } from "@slack/types";
import { useContext } from "react";
import { AttachmentContext } from "../attachmentContext";
import { TrackActions } from "../context";
import { CutText } from "../CutText";
import { SectionAccessoryContext } from "../elements/accessoryContext";
import { Element } from "../elements/Element";
import { useVisibleTo } from "../elements/useVisibleTo";
import { Text, type TextObject } from "../Text";
import { PendingSpinner } from "./Actions";
import type { BlockProps, Json } from "../types";

/** Accessories Slack stacks full-width below the text instead of beside it. */
const STACKED_ACCESSORIES = new Set(["checkboxes", "radio_buttons"]);

export function Section({ block, blockId }: BlockProps<SectionBlock>) {
  // Slack cuts a long text in an attachment, unless the block has `expand`
  // (message-attachments/expand). Elsewhere Block Kit Builder draws all of it, however long
  // (section/long-content, show-more), and `expand` changes nothing.
  const SectionText = useContext(AttachmentContext) && block.expand !== true ? CutText : Text;
  const given = asObject<Json>(block.accessory);
  const visible = useVisibleTo();
  const accessory = given && visible(given) ? given : undefined;
  const stacked = accessory !== undefined && STACKED_ACCESSORIES.has(accessory.type as string);

  return (
    <div
      className={`sbk-section${accessory ? " sbk-section--has-accessory" : ""}${stacked ? " sbk-section--stacked" : ""}`}
    >
      <div className="sbk-section__content">
        {block.text && (
          <div className="sbk-section__text">
            <SectionText text={block.text} />
          </div>
        )}
        {block.fields && (
          <div className="sbk-section__fields">
            {objectsIn<TextObject>(block.fields).map((field, i) => (
              <div key={i} className="sbk-section__field">
                <SectionText text={field} />
              </div>
            ))}
          </div>
        )}
      </div>
      {accessory && (
        <TrackActions elements={[accessory]}>
          {(pending) => (
            <div
              className={`sbk-section__accessory sbk-section__accessory--${classModifier(accessory.type) ?? "unsupported"}`}
              aria-busy={pending || undefined}
            >
              <SectionAccessoryContext.Provider value={true}>
                <Element element={accessory} blockId={blockId} />
              </SectionAccessoryContext.Provider>
              {/* While the app handles the accessory's action, as Slack does. */}
              {pending && <PendingSpinner className="sbk-section__spinner" />}
            </div>
          )}
        </TrackActions>
      )}
    </div>
  );
}

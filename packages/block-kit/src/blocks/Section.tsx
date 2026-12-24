import { asObject, classModifier, objectsIn } from "../payloadValues";
import type { SectionBlock } from "@slack/types";
import { TrackActions } from "../context";
import { SectionAccessoryContext } from "../elements/accessoryContext";
import { Element } from "../elements/Element";
import { Text, type TextObject } from "../Text";
import { PendingSpinner } from "./Actions";
import type { BlockProps, Json } from "../types";

/** Accessories Slack stacks full-width below the text instead of beside it. */
const STACKED_ACCESSORIES = new Set(["checkboxes", "radio_buttons"]);

export function Section({ block, blockId }: BlockProps<SectionBlock>) {
  const accessory = asObject<Json>(block.accessory);
  const stacked = accessory !== undefined && STACKED_ACCESSORIES.has(accessory.type as string);

  return (
    <div
      className={`sbk-section${accessory ? " sbk-section--has-accessory" : ""}${stacked ? " sbk-section--stacked" : ""}`}
    >
      <div className="sbk-section__content">
        {/* All of the text, however long, as Block Kit Builder draws it (section/long-content,
            show-more); `expand` changes nothing there, so it's ignored here. */}
        {block.text && (
          <div className="sbk-section__text">
            <Text text={block.text} />
          </div>
        )}
        {block.fields && (
          <div className="sbk-section__fields">
            {objectsIn<TextObject>(block.fields).map((field, i) => (
              <div key={i} className="sbk-section__field">
                <Text text={field} />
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

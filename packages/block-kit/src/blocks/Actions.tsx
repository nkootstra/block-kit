import type { ActionsBlock } from "@slack/types";
import { useState } from "react";
import { TrackActions, useBlockKitConfig } from "../context";
import { SpinnerIcon } from "../data/statusIcon";
import { Element } from "../elements/Element";
import { SmallFieldContext } from "../elements/inputBlockContext";
import { useVisibleTo } from "../elements/useVisibleTo";
import { asString, objectsIn } from "../payloadValues";
import type { BlockProps, Json } from "../types";

// Slack's Builder gives these element types their own full-width row in an actions block,
// stacked vertically, instead of letting them sit side-by-side with other actions like a button
// or select does. Confirmed via inspect.ts against catalog/actions/checkboxes and
// catalog/actions/radio-buttons (`p-actions_block__action--full_width`).
const FULL_WIDTH_TYPES = new Set(["checkboxes", "radio_buttons"]);

// Slack shows the first five elements and a "+ N more" button for the rest
// (`bk_actions_block_truncation`, extra/fidelity/actions/many-items).
const VISIBLE_ELEMENTS = 5;

export function Actions({ block, blockId }: BlockProps<ActionsBlock>) {
  const [expanded, setExpanded] = useState(false);
  // Slack lays a modal's actions block out in two columns (`extra/modal/actions-blocks`).
  const columns = useBlockKitConfig().surface === "modal";
  const elements = objectsIn<Json>(block.elements).filter(useVisibleTo());
  const hidden = expanded ? 0 : Math.max(0, elements.length - VISIBLE_ELEMENTS);
  return (
    <TrackActions elements={elements}>
      {(pending) => (
        <div
          className={`sbk-actions${columns ? " sbk-actions--columns" : ""}`}
          aria-busy={pending || undefined}
        >
          {elements.slice(0, elements.length - hidden).map((element, i) => {
            const fullWidth =
              FULL_WIDTH_TYPES.has(element.type as string) ||
              // Its two boxes stretch to fill a message's row (extra/actions/more-elements). In a
              // modal it takes half, with the time under the date (extra/modal/actions-pickers).
              (!columns && element.type === "datetimepicker");
            return (
              <div
                key={asString(element.action_id) ?? i}
                className={`sbk-actions__action${fullWidth ? " sbk-actions__action--full-width" : ""}`}
              >
                <SmallFieldContext.Provider value={columns}>
                  <Element element={element} blockId={blockId} />
                </SmallFieldContext.Provider>
              </div>
            );
          })}
          {hidden > 0 && (
            <div className="sbk-actions__action">
              <button
                type="button"
                className="sbk-button sbk-actions__more"
                onClick={() => setExpanded(true)}
              >
                {`+ ${hidden} more`}
              </button>
            </div>
          )}
          {/* While the app handles an action (onAction/onPayload returned a promise), as Slack does. */}
          {pending && <PendingSpinner className="sbk-actions__spinner" />}
        </div>
      )}
    </TrackActions>
  );
}

/** Slack's `p-block-kit-element__loading`: a 24px blue spinner, placed by `className`. */
export function PendingSpinner({ className }: { className: string }) {
  return (
    <div className={className}>
      <SpinnerIcon size={24} className="sbk-pending-spinner" />
    </div>
  );
}

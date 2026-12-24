import {
  createContext,
  type KeyboardEvent,
  type ReactNode,
  type SyntheticEvent,
  useContext,
  useId,
  useMemo,
} from "react";
import { asObject, asString } from "../payloadValues";
import { Tooltip } from "../Tooltip";
import type { Json } from "../types";
import { useInInputBlock } from "./inputBlockContext";

interface DisabledProps {
  "aria-disabled": true;
  "aria-describedby": string;
}

const DisabledContext = createContext<DisabledProps | undefined>(undefined);

/**
 * What a disabled element's control gets, or undefined for an element that isn't disabled. As in
 * Slack, a control says it's disabled with `aria-disabled` and stays in the tab order, so its
 * reason can be read (extra/actions/disabled).
 */
export function useDisabled(): DisabledProps | undefined {
  return useContext(DisabledContext);
}

/** Slack's words for an element without a `disabled_reason` (extra/actions/disabled@keys). */
const NO_REASON = "This action isn’t available";

/** The reason stands closer to its control than Slack's other tooltips do (`disabled@why`). */
const REASON_GAP = 3;

/** Keys that leave a control as it is: moving on, and closing the modal or menu around it. */
const PASSES = new Set(["Tab", "Escape", "Shift", "Control", "Alt", "Meta"]);

/**
 * An element with `disabled: true`: its reason as a tooltip and for screen readers, and no press,
 * key or text getting through to it, whatever the element is.
 */
export function DisabledElement({ element, children }: { element: Json; children: ReactNode }) {
  const inInput = useInInputBlock();
  const reasonId = useId();
  const own = asString(asObject(element.disabled_reason)?.text);
  // The app's words take their own direction; ours are in the page's (extra/actions/disabled).
  const reason = own ? <span dir="auto">{own}</span> : NO_REASON;
  const props = useMemo<DisabledProps>(
    () => ({ "aria-disabled": true, "aria-describedby": reasonId }),
    [reasonId],
  );
  const stop = (e: SyntheticEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };
  return (
    <DisabledContext.Provider value={props}>
      <Tooltip
        label={reason}
        gap={REASON_GAP}
        // A checkbox shows its reason on hover only (disabled-inputs@focus-checkbox-1).
        focus={element.type !== "checkboxes"}
      >
        <span
          className={`sbk-disabled${inInput ? " sbk-disabled--input" : ""}`}
          onMouseDownCapture={(e) => {
            // As a press beside it would, one on a button or select takes the focus away. A text
            // field or checkbox gets it (extra/actions/disabled@keys, disabled-inputs@press).
            const target = e.target as Element;
            if (!target.closest("button, .sbk-select, [role=combobox]")) return;
            e.preventDefault();
            (document.activeElement as HTMLElement | null)?.blur();
          }}
          onClickCapture={stop}
          onChangeCapture={stop}
          onKeyDownCapture={(e: KeyboardEvent) => {
            // A shortcut such as Ctrl+C or Ctrl+R is the browser's.
            if (!PASSES.has(e.key) && !e.ctrlKey && !e.metaKey) stop(e);
          }}
        >
          {children}
          <span id={reasonId} className="sbk-visually-hidden">
            {reason}
          </span>
        </span>
      </Tooltip>
    </DisabledContext.Provider>
  );
}

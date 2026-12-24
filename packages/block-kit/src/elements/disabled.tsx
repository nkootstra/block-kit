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
  const reason = asString(asObject(element.disabled_reason)?.text) || NO_REASON;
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
      <Tooltip label={<span dir="auto">{reason}</span>} gap={REASON_GAP}>
        <span
          className={`sbk-disabled${inInput ? " sbk-disabled--input" : ""}`}
          // A press doesn't give the control the focus (extra/actions/disabled@press).
          onMouseDownCapture={(e) => e.preventDefault()}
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

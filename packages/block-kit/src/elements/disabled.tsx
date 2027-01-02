import {
  createContext,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type SyntheticEvent,
  useContext,
  useId,
  useMemo,
  useRef,
} from "react";
import { asObject, asString } from "../payloadValues";
import { Tooltip } from "../Tooltip";
import type { Json } from "../types";
import { useClientLayoutEffect } from "../useClientLayoutEffect";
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
/** And it shows sooner (10 hovers on each of 7 elements in Block Kit Builder, 2 January 2027). */
const REASON_DELAY_MS = 150;

/** Keys that leave a control as it is: moving on, and closing the modal or menu around it. */
const PASSES = new Set(["Tab", "Escape", "Shift", "Control", "Alt", "Meta"]);

/**
 * Runs `close` when an update disables the element: a list, calendar or confirm dialog it had open
 * would otherwise stay, with nothing in it that works.
 */
export function useCloseWhenDisabled(close: () => void) {
  const isDisabled = useDisabled() !== undefined;
  const latest = useRef(close);
  latest.current = close;
  useClientLayoutEffect(() => {
    if (isDisabled) latest.current();
  }, [isDisabled]);
}

/**
 * Around every element that can be disabled. With `disabled: true` it shows the reason as a tooltip
 * and to screen readers, and lets no press, key or text through, whatever the element is. Without, it
 * does nothing and has no box of its own. It's there in both, so an update that disables an element
 * keeps what the user entered and where the focus is.
 */
export function CanBeDisabled({ element, children }: { element: Json; children: ReactNode }) {
  const isDisabled = element.disabled === true;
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
  const blocked = {
    className: `sbk-disabled${inInput ? " sbk-disabled--input" : ""}`,
    onMouseDownCapture: (e: MouseEvent) => {
      // As a press beside it would, one on a button or select takes the focus away. A text
      // field or checkbox gets it (extra/actions/disabled@keys, disabled-inputs@press).
      const target = e.target as Element;
      if (!target.closest("button, .sbk-select, [role=combobox]")) return;
      e.preventDefault();
      (document.activeElement as HTMLElement | null)?.blur();
    },
    onClickCapture: stop,
    onChangeCapture: stop,
    onKeyDownCapture: (e: KeyboardEvent) => {
      // A shortcut such as Ctrl+C or Ctrl+R is the browser's.
      if (!PASSES.has(e.key) && !e.ctrlKey && !e.metaKey) stop(e);
    },
  };
  return (
    <DisabledContext.Provider value={isDisabled ? props : undefined}>
      <Tooltip
        label={isDisabled ? reason : undefined}
        gap={REASON_GAP}
        delay={REASON_DELAY_MS}
        // A checkbox shows its reason on hover only (disabled-inputs@focus-checkbox-1).
        focus={element.type !== "checkboxes"}
      >
        <span {...(isDisabled ? blocked : { className: "sbk-element" })}>
          {children}
          {isDisabled && (
            <span id={reasonId} className="sbk-visually-hidden">
              {reason}
            </span>
          )}
        </span>
      </Tooltip>
    </DisabledContext.Provider>
  );
}

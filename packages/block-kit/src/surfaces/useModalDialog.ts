import { type KeyboardEvent, useEffect, useId, useRef } from "react";
import { isComposing } from "../elements/isComposing";

const CONTROLS =
  'a[href], button, input, select, textarea, [tabindex], [contenteditable=""], [contenteditable="true"]';

function isRadio(el: Element): el is HTMLInputElement {
  return el instanceof HTMLInputElement && el.type === "radio";
}

/** Tab stops once at a radio group, on whichever of its options is chosen. */
function sameStop(a: Element | null, b: Element | undefined): boolean {
  if (!a || !b) return false;
  return a === b || (isRadio(a) && isRadio(b) && a.name !== "" && a.name === b.name);
}

/** What Tab stops at inside `root`, in order. */
function tabStops(root: Element): HTMLElement[] {
  const controls = [...root.querySelectorAll<HTMLElement>(CONTROLS)].filter(
    (el) =>
      el.tabIndex >= 0 &&
      !el.matches(":disabled") &&
      !el.closest("[hidden]") &&
      el.checkVisibility?.({ visibilityProperty: true }) !== false,
  );
  const stops = controls.filter(
    (el) => !isRadio(el) || el.checked || !controls.some((o) => sameStop(o, el) && isChecked(o)),
  );
  // Browsers also stop at a scrolling area with no controls of its own, so its text can be read.
  const body = root.querySelector<HTMLElement>(".sbk-modal__body");
  if (body && body.scrollHeight > body.clientHeight && !stops.some((el) => body.contains(el))) {
    const after = stops.findIndex(
      (el) => body.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING,
    );
    stops.splice(after === -1 ? stops.length : after, 0, body);
  }
  return stops;
}

function isChecked(el: Element): boolean {
  return isRadio(el) && el.checked;
}

/** Moves on from the last Tab stop in `root` to the first, and back. The browser does the rest. */
function wrapTab(event: Pick<KeyboardEvent, "shiftKey" | "preventDefault">, root: Element) {
  const stops = tabStops(root);
  const active = document.activeElement;
  const first = stops[0];
  const last = stops.at(-1);
  const outside = !root.contains(active);
  if (event.shiftKey) {
    if (!outside && active !== root && !sameStop(active, first)) return;
    event.preventDefault();
    last?.focus();
  } else {
    if (!outside && first && !sameStop(active, last)) return;
    event.preventDefault();
    first?.focus();
  }
}

/**
 * Makes an opened modal a dialog: its role and name, Tab going round inside it, and Escape closing
 * it, once nothing in `openLayers` is left to close. A modal drawn on its own (`opened` false) is a
 * still: it gets no props and handles no keys.
 *
 * No recording shows the keys in Slack's own modal; these follow its confirm and selection dialogs.
 */
export function useModalDialog(
  opened: boolean,
  title: string | undefined,
  dismiss: () => void,
  openLayers: ReadonlySet<() => void>,
) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();

  function handleKey(
    event: Pick<KeyboardEvent, "key" | "shiftKey" | "preventDefault">,
    layer: Element,
  ) {
    if (event.key === "Tab") wrapTab(event, layer);
    else if (event.key === "Escape") {
      event.preventDefault();
      // A list or calendar the focus has left is still open, and closes first.
      const closeLayer = [...openLayers].at(-1);
      if (closeLayer) closeLayer();
      else dismiss();
    }
  }
  const latest = useRef(handleKey);
  useEffect(() => {
    latest.current = handleKey;
  });

  // After a click beside the modal, or once the focused element is gone, the page has the keys.
  useEffect(() => {
    if (!opened) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.target !== document.body || event.defaultPrevented) return;
      const dialogs = document.querySelectorAll('[aria-modal="true"]');
      if (ref.current && dialogs[dialogs.length - 1] === ref.current)
        latest.current(event, ref.current);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [opened]);

  if (!opened) return { ref, titleId: undefined, dialogProps: undefined };
  return {
    ref,
    titleId: title ? titleId : undefined,
    dialogProps: {
      role: "dialog",
      "aria-modal": true,
      ...(title ? { "aria-labelledby": titleId } : { "aria-label": "Modal" }),
      tabIndex: -1,
      onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => {
        // Something open in the modal took the key: Escape closes a list or calendar first.
        if (event.defaultPrevented || isComposing(event)) return;
        const target = event.target as Element;
        // A dialog opened from the modal has its own keys. React passes them on here.
        const dialog = target.closest('[aria-modal="true"]');
        if (dialog && dialog !== event.currentTarget) return;
        // A calendar or cell popover is drawn at the end of the page: Tab goes round in it, too.
        const inside = event.currentTarget.contains(target);
        const layer = inside ? event.currentTarget : target.closest(".sbk-root");
        if (!layer) return;
        if (event.key === "Escape") event.stopPropagation();
        handleKey(event, layer);
      },
    } as const,
  };
}

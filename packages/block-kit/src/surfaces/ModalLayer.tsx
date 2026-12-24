import { type FocusEvent, type ReactNode, useEffect, useRef, useState } from "react";
import type { StackedView } from "../context";

export interface ModalLayerProps {
  stack: StackedView[];
  renderEntry: (entry: StackedView) => ReactNode;
}

/** Whether nothing on the page has the focus. */
function focusIsLost(): boolean {
  return document.activeElement === null || document.activeElement === document.body;
}

/**
 * The dimmed overlay that modals opened through `views` sit on. Every view in the stack stays
 * mounted (only the top one is shown) so going back after a push keeps the earlier view's input.
 *
 * It moves the focus as Slack's confirm dialog does (`extra/actions/more-elements@confirm-escape`): onto the
 * modal as it opens, and back to what opened it as the last one closes. Going back to an earlier
 * view returns to where the focus was in it.
 */
export function ModalLayer({ stack, renderEntry }: ModalLayerProps) {
  const topRef = useRef<HTMLDivElement>(null);
  const [opener] = useState(() =>
    typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null),
  );
  const lastFocused = useRef(new Map<string | undefined, HTMLElement>());
  const shownId = useRef<string>(undefined);
  const topId = stack.at(-1)?.view.id;

  useEffect(() => {
    const top = topRef.current;
    const changed = shownId.current !== topId;
    shownId.current = topId;
    // `focus_on_load` has already put it on a field, and an update leaves it where it is unless the
    // element that had it is gone.
    if (!top || top.contains(document.activeElement) || (!changed && !focusIsLost())) return;
    const last = lastFocused.current.get(topId);
    const target = last && top.contains(last) ? last : top.querySelector<HTMLElement>(".sbk-modal");
    target?.focus({ preventScroll: true });
  }, [stack, topId]);

  useEffect(
    () => () => {
      // Only when the modal took the focus with it: the app may have moved it as it closed.
      if (focusIsLost() && opener?.isConnected) opener.focus({ preventScroll: true });
    },
    [opener],
  );

  return (
    <div className="sbk-modal-layer">
      {stack.map((entry, i) => (
        <div
          key={entry.view.id}
          ref={i === stack.length - 1 ? topRef : undefined}
          className="sbk-modal-layer__view"
          hidden={i !== stack.length - 1}
          onFocusCapture={(event: FocusEvent<HTMLDivElement>) => {
            // React also reports focus in the view's menus and dialogs, which are drawn elsewhere.
            if (event.currentTarget.contains(event.target))
              lastFocused.current.set(entry.view.id, event.target as HTMLElement);
          }}
        >
          {renderEntry(entry)}
        </div>
      ))}
    </div>
  );
}

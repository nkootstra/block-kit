import { type MouseEvent, useRef } from "react";

/**
 * Closes a dialog from the overlay it sits on, for the overlay's props. The press has to begin and
 * end there: the browser also fires a click on the overlay for a press that leaves the dialog, or
 * enters it, as when text is selected past the dialog's edge. Slack's dialogs stay open then
 * (Block Kit Builder, 25 December 2026). While a list is open over the dialog, a press
 * closes only that: `listOpen`.
 */
export function useOverlayClose(onClose: () => void, listOpen = false) {
  const keeps = useRef(false);
  const onOverlay = (event: MouseEvent) => event.target === event.currentTarget;
  return {
    onMouseDown: (event: MouseEvent) => {
      // The focus would go to the page's body, where the dialog no longer hears Escape.
      if (onOverlay(event)) event.preventDefault();
      keeps.current = listOpen || !onOverlay(event);
    },
    onMouseUp: (event: MouseEvent) => {
      if (!onOverlay(event)) keeps.current = true;
    },
    onClick: (event: MouseEvent) => {
      // React hands events in a portal on to what the dialog was opened from.
      event.stopPropagation();
      if (onOverlay(event) && !keeps.current) onClose();
      keeps.current = false;
    },
  };
}

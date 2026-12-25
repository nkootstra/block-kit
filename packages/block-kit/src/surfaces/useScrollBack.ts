import { type FocusEvent, useEffect, useRef } from "react";

/** Whether the focus is in the box, or in a menu that is portalled out of it. */
const hasFocus = (box: HTMLElement) =>
  box.contains(document.activeElement) ||
  box.querySelector('[aria-haspopup][aria-expanded="true"]') !== null;

/**
 * Puts a box with `overflow: hidden` back at its start once the focus has left it. A browser scrolls
 * such a box to a control that gets the focus, and then only another control scrolls it back: it has
 * no scrollbar, and a wheel or a finger doesn't move it.
 *
 * Not every way to lose the focus sends an event (a menu that closes while it has the focus sends
 * none in Safari and Firefox), so this looks at where the focus is after anything that can move it.
 */
export function useScrollBack() {
  const stop = useRef<(() => void) | undefined>(undefined);
  // Cleared too: StrictMode and Activity run the cleanup and keep the component.
  useEffect(
    () => () => {
      stop.current?.();
      stop.current = undefined;
    },
    [],
  );

  return {
    onFocus: ({ currentTarget }: FocusEvent<HTMLElement>) => {
      stop.current ??= watchFocus(currentTarget, () => {
        stop.current = undefined;
        currentTarget.scrollLeft = 0;
      });
    },
  };
}

/** Calls `onLeave` once the focus has left the box; the function it returns stops that. */
function watchFocus(box: HTMLElement, onLeave: () => void): () => void {
  const listeners = new AbortController();
  let pressed = false;
  let frame = 0;

  const look = () => {
    // Safari gives a button no focus when it's pressed: moving it from under the pointer would lose
    // the click.
    if (pressed || hasFocus(box)) return;
    stop();
    onLeave();
  };
  // Two frames on: a menu closed with Escape gives the focus back in the next one.
  const lookSoon = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(look);
    });
  };
  const press = (e: Event) => {
    pressed = e.type === "pointerdown";
    lookSoon();
  };

  const changes = new MutationObserver(lookSoon);
  const stop = () => {
    listeners.abort();
    changes.disconnect();
    cancelAnimationFrame(frame);
  };

  const { signal } = listeners;
  // A menu that closes changes its button, and a button can disappear with its menu open.
  changes.observe(box, { subtree: true, childList: true, attributeFilter: ["aria-expanded"] });
  box.addEventListener("focusout", lookSoon, { signal });
  for (const type of ["pointerdown", "pointerup", "pointercancel"])
    window.addEventListener(type, press, { signal, capture: true });
  return stop;
}

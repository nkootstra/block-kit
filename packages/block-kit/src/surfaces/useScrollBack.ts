import { type FocusEvent, useRef } from "react";

/**
 * Puts a box with `overflow: hidden` back at its start once the focus leaves it. A browser scrolls
 * such a box to a control that gets the focus, and then only another control scrolls it back: it has
 * no scrollbar, and a wheel or a finger doesn't move it.
 *
 * The handlers are React's, so they also hear the focus in a menu of the box that is portalled out
 * of it.
 */
export function useScrollBack() {
  const left = useRef<{ box: HTMLElement; control: Element } | undefined>(undefined);
  const pressed = useRef(false);

  function scrollBack() {
    // Safari gives a button no focus when it's pressed: moving it from under the pointer would lose
    // the click. And while another window has the focus, the control is still the active element.
    if (!left.current || pressed.current || document.activeElement === left.current.control) return;
    left.current.box.scrollLeft = 0;
    left.current = undefined;
  }

  return {
    onFocus: () => {
      left.current = undefined;
    },
    // After the event, when the control that gets the focus, if any, has it.
    onBlur: (e: FocusEvent<HTMLElement>) => {
      left.current = { box: e.currentTarget, control: e.target };
      setTimeout(scrollBack);
    },
    onPointerDownCapture: () => {
      pressed.current = true;
      const release = () => {
        pressed.current = false;
        removeEventListener("pointerup", release);
        removeEventListener("pointercancel", release);
        setTimeout(scrollBack);
      };
      addEventListener("pointerup", release);
      addEventListener("pointercancel", release);
    },
  };
}

import { type ReactNode, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useClientLayoutEffect } from "../useClientLayoutEffect";

/**
 * Slack's toggle-bar blocks (plan, task_card) slide open and shut: the block's height transitions
 * over 0.25s while its overflow is clipped. This does the same for the content under the toggle. It
 * keeps the content mounted until the closing transition ends, and skips the animation when the
 * stylesheet sets no transition (reduced motion, or no CSS loaded).
 */
export function Collapse({
  open,
  className,
  keepMounted = false,
  children,
}: {
  open: boolean;
  /** Sets a block's own timing, e.g. the container's shorter, eased slide. */
  className?: string;
  /** Keeps closed content on the page, hidden, for fields whose values and errors still count. */
  keepMounted?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // Whether the content is shown: it opens with `open` but only closes once the transition ends.
  const [shown, setShown] = useState(open);
  if (open && !shown) setShown(true);
  // What `open` was last time, so only a toggle animates (not the first render).
  const was = useRef(open);

  useClientLayoutEffect(() => {
    // Set on the node, not as a prop: React 18 doesn't know `inert` and drops a boolean value.
    ref.current?.toggleAttribute("inert", !open);
    if (was.current === open) return;
    was.current = open;
    const el = ref.current;
    if (!el) return;
    if (!(parseFloat(getComputedStyle(el).transitionDuration) > 0)) {
      // No transition to wait for, and only the stylesheet can say so: unmount now.
      // eslint-disable-next-line react/set-state-in-effect
      if (!open) setShown(false);
      return;
    }
    // Start from the current height: 0 for fresh content, or wherever an interrupted transition is.
    const from = el.style.height ? el.offsetHeight : open ? 0 : el.offsetHeight;
    el.style.height = `${from}px`;
    void el.offsetHeight;
    // One inside that opens at the same time has started its own slide, from 0 (its effect runs
    // first). It's open at once instead, so this one slides to the height it keeps.
    if (open) {
      for (const inner of el.querySelectorAll<HTMLElement>(".sbk-collapse:not([inert])")) {
        inner.style.height = "";
      }
    }
    const to = open ? el.scrollHeight : 0;
    if (from === to) {
      // Toggled back before the slide got going: nothing moves, so no transitionend will come.
      el.style.height = "";
      if (!open) setShown(false);
      return;
    }
    el.style.height = `${to}px`;
  }, [open]);

  if (!shown && !keepMounted) return null;
  return (
    <div
      ref={ref}
      hidden={!shown}
      className={className ? `sbk-collapse ${className}` : "sbk-collapse"}
      onTransitionEnd={(e) => {
        if (e.target !== e.currentTarget || e.propertyName !== "height") return;
        // Hidden before the height comes off, or the closed content is drawn at full height for a frame.
        if (!open) flushSync(() => setShown(false));
        e.currentTarget.style.height = "";
      }}
    >
      {children}
    </div>
  );
}

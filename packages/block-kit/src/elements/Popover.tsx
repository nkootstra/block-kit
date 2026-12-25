import { type ReactNode, type RefObject, useContext, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useBlockKitConfig } from "../context";
import { HiddenBlockContext, OpenLayersContext } from "../openLayers";
import { useClientLayoutEffect } from "../useClientLayoutEffect";

/** Space between the anchor and the popover, as in Slack's menus. */
const DEFAULT_GAP = 4;
/** The least space kept between a popover and the window's left and right edges. */
const EDGE = 8;

/** Slack's select menus, time list and calendar overlap their field's bottom 4px instead. */
export const MENU_GAP = -4;

export interface PopoverProps {
  /** The element the popover opens from; it's placed below it, or above when there's no room. */
  anchorRef: RefObject<HTMLElement | null>;
  /**
   * Called on a press outside both the anchor and the popover, and on an Escape in the modal it's in
   * that nothing else has taken.
   */
  onDismiss: () => void;
  /** Whether a press outside it leaves it open: under a dialog, which takes the press. */
  staysOnPress?: boolean;
  /**
   * Controls outside it, as a selector, whose plain left press only dismisses the popover: it neither
   * reaches the control nor moves the focus. Any other press outside does both.
   */
  absorbs?: string;
  /** Space between the anchor and the popover; Slack's table sort menu sits flush below its header. */
  gap?: number;
  /** Horizontal shift from the anchor's left edge; Slack's select menus start 12px to its left. */
  offsetX?: number;
  /**
   * Called once the popover is placed and visible. It renders hidden until then, and a hidden
   * element can't take focus, so move focus into the popover here rather than when it mounts.
   */
  onPlaced?: () => void;
  children: ReactNode;
}

/**
 * Keeps the click that ends the press under way from reaching anything. That click follows the
 * release at once. A release can go unheard (a dialog of the browser's opens, a script stops it),
 * so the next press ends this one too, and a click without a press (`detail` 0: the keyboard's or a
 * script's) is let through.
 */
function absorbClick() {
  const press = new AbortController();
  const end = () => press.abort();
  const options = { capture: true, signal: press.signal };
  window.addEventListener("mousedown", end, options);
  window.addEventListener("mouseup", () => setTimeout(end), options);
  window.addEventListener(
    "click",
    (e) => {
      if (e.detail === 0) return;
      e.preventDefault();
      e.stopPropagation();
      end();
    },
    options,
  );
}

/**
 * The layer a menu or calendar opens in. Slack mounts its popovers at the top of the page, so a
 * message list, a modal body or a carousel never clips them; this portals to `<body>` the same way
 * and keeps the popover pinned to its anchor as the page scrolls or resizes, or the anchor or its
 * content does.
 * Where keeping its alignment would run it past the window's left or right edge (a narrow phone
 * screen), it shifts just enough to stay inside. `--sbk-popover-room` has the width between those
 * edges, for content that is wider than a narrow window and has to give way.
 * The layer is as wide as the anchor, so a child sized `width: 100%` matches the control it opened
 * from. `--sbk-anchor-width` has the same width for a list's rows, whose own 100% leaves out the
 * list's scrollbar.
 */
export function Popover({
  anchorRef,
  onDismiss,
  staysOnPress = false,
  absorbs,
  gap = DEFAULT_GAP,
  offsetX = 0,
  onPlaced,
  children,
}: PopoverProps) {
  const { theme } = useBlockKitConfig();
  const layerRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ top: number; left: number; width: number } | null>(
    null,
  );
  // The latest onDismiss, for the listeners below without re-adding them on every render.
  const dismiss = useRef(onDismiss);
  const stays = useRef(staysOnPress);
  useClientLayoutEffect(() => {
    dismiss.current = onDismiss;
    stays.current = staysOnPress;
  });

  // A message update can hide the block it opened from. Before the next paint, or it would be seen in
  // the corner of the page: a hidden anchor has no place.
  const anchorHidden = useContext(HiddenBlockContext);
  useClientLayoutEffect(() => {
    if (anchorHidden) dismiss.current();
  }, [anchorHidden]);

  useClientLayoutEffect(() => {
    function place() {
      const anchor = anchorRef.current;
      const layer = layerRef.current;
      if (!anchor || !layer) return;
      const a = anchor.getBoundingClientRect();
      const windowWidth = document.documentElement.clientWidth;
      // Before anything is measured, as the content's width can follow it.
      layer.style.setProperty("--sbk-popover-room", `${windowWidth - 2 * EDGE}px`);
      const height = (layer.firstElementChild as HTMLElement | null)?.offsetHeight ?? 0;
      const below = a.bottom + gap;
      const above = a.top - gap - height;
      const fitsBelow = below + height <= window.innerHeight;
      const fitsAbove = above >= 0;
      let top = !fitsBelow && fitsAbove ? above : below;
      // Taller than the room on either side: keep it on screen rather than past the window's edge,
      // with the default gap to spare even for a popover that overlaps its anchor (`MENU_GAP`).
      if (!fitsBelow && !fitsAbove) {
        top = Math.max(DEFAULT_GAP, Math.min(below, window.innerHeight - height - DEFAULT_GAP));
      }
      // The content is positioned inside a layer as wide as the anchor (a calendar right-aligned to
      // it, a menu left-aligned), so size the layer first and measure where the content lands.
      layer.style.width = `${a.width}px`;
      layer.style.setProperty("--sbk-anchor-width", `${a.width}px`);
      const content = layer.firstElementChild?.getBoundingClientRect();
      const layerLeft = layer.getBoundingClientRect().left;
      let left = a.left + offsetX;
      if (content) {
        // Keep Slack's alignment while it fits; otherwise shift just enough to stay in the window,
        // the left edge winning when the content is wider than the window.
        const contentLeft = left + content.left - layerLeft;
        const room = windowWidth - EDGE;
        const shift = Math.max(
          EDGE - contentLeft,
          Math.min(0, room - (contentLeft + content.width)),
        );
        left += shift;
        // Slack places its popovers on whole pixels; a calendar right-aligned to a field 194.5px
        // wide would otherwise start on a half pixel and blur its text.
        const placedLeft = left + content.left - layerLeft;
        left += Math.round(placedLeft) - placedLeft;
      }
      setPosition({ top: Math.round(top), left, width: a.width });
    }
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    // Its content can change size while open (a select filtering its options), which moves a popover
    // placed above its anchor; so can the anchor (a multi-select's field growing with a chip), which
    // moves one placed below it.
    const content = layerRef.current?.firstElementChild;
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    if (content) resize?.observe(content);
    if (anchorRef.current) resize?.observe(anchorRef.current);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
      resize?.disconnect();
    };
  }, [anchorRef, gap, offsetX]);

  // Once, on the first placement: later ones only follow the anchor as the page scrolls.
  const placed = position !== null;
  const notified = useRef(false);
  useEffect(() => {
    if (!placed || notified.current) return;
    notified.current = true;
    onPlaced?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placed]);

  // The last press inside it. That includes one in a layer opened from its content, such as a link's
  // card: that is portaled out of this one, but React's events still come through here.
  const pressedInside = useRef<Event | null>(null);
  useEffect(() => {
    const outside = (target: Node) =>
      !anchorRef.current?.contains(target) && !layerRef.current?.contains(target);
    function onDocDown(e: MouseEvent) {
      if (stays.current) return;
      if (e !== pressedInside.current && outside(e.target as Node)) dismiss.current();
    }
    // On the way down, before the control's own handlers and the focus the press would give it.
    function onAbsorbedDown(e: MouseEvent) {
      // Only a plain left press ends in a click; others open the context menu, or do nothing here.
      if (stays.current || e.button !== 0 || e.ctrlKey) return;
      const target = e.target as Element;
      if (!absorbs || !outside(target) || !target.closest?.(absorbs)) return;
      e.preventDefault();
      e.stopPropagation();
      absorbClick();
      dismiss.current();
    }
    document.addEventListener("mousedown", onDocDown);
    document.addEventListener("mousedown", onAbsorbedDown, true);
    return () => {
      document.removeEventListener("mousedown", onDocDown);
      document.removeEventListener("mousedown", onAbsorbedDown, true);
    };
  }, [anchorRef, absorbs]);

  // A modal the app opens, or a view it pushes, takes the focus and covers what the popover belongs to.
  useEffect(() => {
    const shown = [...document.querySelectorAll(".sbk-modal-layer__view:not([hidden])")].at(-1);
    function onFocusIn(e: FocusEvent) {
      const view = (e.target as Element).closest?.(".sbk-modal-layer__view");
      if (view && view !== shown) dismiss.current();
    }
    document.addEventListener("focusin", onFocusIn);
    return () => document.removeEventListener("focusin", onFocusIn);
  }, []);

  const openLayers = useContext(OpenLayersContext);
  useEffect(() => {
    if (!openLayers) return;
    const close = () => dismiss.current();
    openLayers.add(close);
    return () => {
      openLayers.delete(close);
    };
  }, [openLayers]);

  if (typeof document === "undefined") return null;
  return createPortal(
    <div
      ref={layerRef}
      className="sbk-root sbk-popover"
      data-theme={theme}
      style={position ?? { top: 0, left: 0, visibility: "hidden" }}
      onMouseDown={(e) => {
        pressedInside.current = e.nativeEvent;
      }}
    >
      {children}
    </div>,
    document.body,
  );
}

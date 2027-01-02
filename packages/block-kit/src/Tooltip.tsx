import {
  cloneElement,
  type FocusEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactElement,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useBlockKitConfig } from "./context";
import { escapedAfterMouse, watchKeys } from "./escapedAfterMouse";
import { useClientLayoutEffect } from "./useClientLayoutEffect";

/** How long the pointer rests on an anchor before its tooltip shows. */
const SHOW_DELAY_MS = 300;
/** As long as Slack waits over a link button (12 hovers in Block Kit Builder, 2 January 2027). */
const LINK_SHOW_DELAY_MS = 150;
/** The least space Slack keeps between a link button's tooltip and the window (the same hovers). */
const LINK_EDGE = 3;
/**
 * The closest the arrow's tip comes to the bubble's side: the corner's 8px and half of the arrow's
 * 12.73px, so it stands on a straight edge. Slack's own limit isn't measured.
 */
const ARROW_INSET = 15;

type Placement = "top" | "bottom";
type Align = "center" | "end";

type AnchorProps = {
  onPointerEnter?: (e: PointerEvent) => void;
  onMouseEnter?: (e: MouseEvent) => void;
  onMouseLeave?: (e: MouseEvent) => void;
  onFocus?: (e: FocusEvent) => void;
  onBlur?: (e: FocusEvent) => void;
  "aria-describedby"?: string;
};

export interface TooltipProps {
  /** Tooltip content; nothing is rendered when empty. */
  label: ReactNode;
  /** A single element to anchor to; it receives the hover/focus handlers. */
  children: ReactElement<AnchorProps>;
  /** Preferred side; flips to the other one when there's no room. Defaults to `top`. */
  placement?: Placement;
  /**
   * `center` (the default) centres it on its anchor; `end` lines its right edge up with the
   * anchor's, as Slack's `top-right` tooltips do.
   */
  align?: Align;
  /** Pixels between the anchor and the bubble. Defaults to 8. */
  gap?: number;
  /** Milliseconds the pointer rests on the anchor before it shows. Defaults to 300, a link's to 150. */
  delay?: number;
  /**
   * `link` is Slack's `c-tooltip__tip--link`, for an address: up to 400px wide instead of 200, its
   * lines start at the left, and it shows sooner.
   */
  variant?: "link";
  /** Whether keyboard focus shows it too. Defaults to true. */
  focus?: boolean;
}

/**
 * Slack's `c-tooltip`: a dark, bold 13px bubble with an arrow, shown above (or below) its anchor
 * after a short hover or on keyboard focus, though not on the focus Escape gives back after the mouse
 * (escapedAfterMouse.ts). It appears and disappears without animation, as in Slack. Portalled to
 * `<body>` so scroll containers and `overflow: hidden` can't clip it.
 */
export function Tooltip({
  label,
  children,
  placement = "top",
  align = "center",
  gap = 8,
  variant,
  delay = variant === "link" ? LINK_SHOW_DELAY_MS : SHOW_DELAY_MS,
  focus = true,
}: TooltipProps) {
  const { theme } = useBlockKitConfig();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<{
    top: number;
    left: number;
    side: Placement;
    fits: boolean;
    /** Where a link's arrow goes when the window's edge pushed the bubble aside. */
    arrow?: number;
  } | null>(null);
  const anchorRef = useRef<Element | null>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // Safari sends a tap the events of a mouse too, and no leave until a tap elsewhere.
  const touched = useRef(false);

  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(watchKeys, []);

  // Without a label there is no tooltip and nothing that notices the pointer leave, so it closes.
  const isEmpty = label === undefined || label === null || label === "";
  if (isEmpty && open) setOpen(false);
  useEffect(() => {
    if (isEmpty) clearTimeout(timer.current);
  }, [isEmpty]);

  // Escape dismisses the tooltip without moving the pointer or focus, as Slack's does
  // (catalog/rich-text/kitchen-sink@poke-copy-1).
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // Before anything else sees it, so a modal it's in stays open.
      e.preventDefault();
      setOpen(false);
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [open]);

  useClientLayoutEffect(() => {
    if (!open) {
      setPosition(null);
      return;
    }
    const anchor = anchorRef.current;
    const tip = tipRef.current;
    if (!anchor || !tip) return;
    const a = anchor.getBoundingClientRect();
    const t = tip.getBoundingClientRect();
    // At the window's edge only a link's tooltip is measured in Slack; the others keep our own place.
    const isLink = variant === "link";
    const room = isLink ? LINK_EDGE : 0;
    const fitsAbove = a.top - gap - t.height >= room;
    const fitsBelow = a.bottom + gap + t.height <= window.innerHeight - room;
    const side: Placement =
      placement === "top"
        ? fitsAbove || !fitsBelow
          ? "top"
          : "bottom"
        : fitsBelow || !fitsAbove
          ? "bottom"
          : "top";
    const middle = a.left + a.width / 2;
    const wanted = align === "end" ? a.right - t.width : middle - t.width / 2;
    const edge = isLink ? LINK_EDGE : 4;
    const left = Math.min(Math.max(edge, wanted), window.innerWidth - t.width - edge);
    const inset = Math.min(ARROW_INSET, t.width / 2);
    // Slack places tooltips on whole pixels, as it does popovers: centred over a button 121.5625px
    // wide, a bubble would otherwise start on a fraction of a pixel and blur its text.
    const top = side === "top" ? a.top - gap - t.height : a.bottom + gap;
    // A text too high for either side (an alt text can have 2,000 characters) starts in the window,
    // over its anchor. Slack's place for one isn't recorded.
    const fits = fitsAbove || fitsBelow;
    setPosition({
      top: Math.round(fits ? top : Math.max(4, Math.min(top, window.innerHeight - t.height - 4))),
      left: Math.round(left),
      side,
      fits,
      // It keeps pointing at the middle of the anchor, as far as the bubble's corners let it.
      ...(isLink &&
        align === "center" &&
        left !== wanted && {
          arrow: Math.min(Math.max(inset, middle - left), t.width - inset),
        }),
    });
  }, [open, placement, align, gap, label, variant]);

  // In the same place as with a label, so an anchor that gets or loses its tooltip isn't built again.
  if (isEmpty)
    return (
      <>
        {children}
        {null}
      </>
    );

  function show(e: { currentTarget: Element }, immediate: boolean) {
    anchorRef.current = e.currentTarget;
    clearTimeout(timer.current);
    if (immediate) setOpen(true);
    else timer.current = setTimeout(() => setOpen(true), delay);
  }

  function hide() {
    clearTimeout(timer.current);
    setOpen(false);
  }

  const props = children.props;
  const anchor = cloneElement(children, {
    onPointerEnter: (e: PointerEvent) => {
      props.onPointerEnter?.(e);
      touched.current = e.pointerType === "touch";
    },
    onMouseEnter: (e: MouseEvent) => {
      props.onMouseEnter?.(e);
      if (!touched.current) show(e, false);
    },
    onMouseLeave: (e: MouseEvent) => {
      props.onMouseLeave?.(e);
      hide();
    },
    onFocus: (e: FocusEvent) => {
      props.onFocus?.(e);
      // After the mouse and Escape the pointer decides, as in Slack: resting on the button, it
      // shows the tooltip again (catalog/data-visualization/area-multi-series@poke-menu-1). Engines
      // disagree on `:focus-visible` there. Otherwise the control in a disabled element's wrapper
      // gets the focus, not the wrapper itself.
      const wanted = escapedAfterMouse()
        ? e.currentTarget.matches(":hover")
        : (e.target as Element).matches?.(":focus-visible");
      if (!focus || !wanted) return;
      show(e, true);
    },
    onBlur: (e: FocusEvent) => {
      props.onBlur?.(e);
      hide();
    },
    "aria-describedby": open ? id : props["aria-describedby"],
  });

  const tip =
    open && typeof document !== "undefined"
      ? createPortal(
          <div
            ref={tipRef}
            id={id}
            role="tooltip"
            data-theme={theme}
            className={`sbk-tooltip sbk-tooltip--${position?.side ?? placement}${align === "end" ? " sbk-tooltip--end" : ""}${variant ? ` sbk-tooltip--${variant}` : ""}`}
            style={
              position
                ? { top: position.top, left: position.left }
                : { top: 0, left: 0, visibility: "hidden" }
            }
          >
            {label}
            {position?.fits !== false && (
              <span
                className="sbk-tooltip__arrow"
                style={{ left: position?.arrow }}
                aria-hidden="true"
              />
            )}
          </div>,
          document.body,
        )
      : null;

  return (
    <>
      {anchor}
      {tip}
    </>
  );
}

import {
  cloneElement,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useBlockKitConfig } from "./context";
import { copyText } from "./data/HoverActions";
import { CopyIcon, LinkIcon, NewWindowIcon } from "./icons";
import { safeUrl, trimUrl } from "./safeUrl";
import { Tooltip } from "./Tooltip";
import { useClientLayoutEffect } from "./useClientLayoutEffect";

/** How long the pointer rests on an anchor before its card shows, as for a tooltip. */
const SHOW_DELAY_MS = 300;
/** How long it stays after the pointer leaves. */
const HIDE_DELAY_MS = 150;
/**
 * Space between the anchor and the card (extra/fidelity/rich-text-channel/mixed@hover-mention-1,
 * message/mrkdwn@hover-link-1).
 */
const GAP = 12;
/** The least space kept between the card and the window's edges. */
const EDGE = 8;

type AnchorProps = {
  onMouseEnter?: (e: MouseEvent) => void;
  onMouseLeave?: (e: MouseEvent) => void;
  onClick?: (e: MouseEvent) => void;
  "aria-describedby"?: string;
};

export interface HoverCardProps {
  /** The card's content. */
  content: ReactNode;
  /**
   * A single element to anchor to; it receives the pointer handlers. As a function it gets the open
   * card's id, for an anchor around the element the card describes.
   */
  children:
    | ReactElement<AnchorProps>
    | ((describedBy: string | undefined) => ReactElement<AnchorProps>);
  /** Extra class on the card. */
  className?: string;
  /**
   * Whether the card describes its anchor (`aria-describedby`) while it shows. True by default,
   * for a card that is only text; false for one with controls of its own, like the link card.
   */
  describes?: boolean;
  /**
   * Where the card sits along its anchor: centred on it (the default), or from its left edge, as
   * Slack's message mention card is
   * (extra/fidelity/rich-text-message-mention/default@hover-entity-1).
   */
  align?: "center" | "start";
  /** How long the pointer rests on the anchor before the card shows, in milliseconds. */
  showDelay?: number;
  /** How long the card stays after the pointer leaves, so it can cross the gap into the card. */
  hideDelay?: number;
  /** The least space above the card: with less it goes below its anchor. */
  topEdge?: number;
}

/**
 * Slack's hover card (`elevation_3 sk_primary_background rounded-lg`): a card in the menu
 * background with the popover shadow, 12px above the element the pointer rests on (centred on it,
 * or from its left edge with `align="start"`), or below it when there's no room above. Unlike a
 * tooltip it follows only the pointer, stays open while the pointer moves into it, and never takes
 * focus. Portalled to `<body>` in the layer menus open in (`sbk-popover`) so scroll containers and
 * `overflow: hidden` can't clip it.
 */
export function HoverCard({
  content,
  children,
  className,
  describes = true,
  align = "center",
  showDelay = SHOW_DELAY_MS,
  hideDelay = HIDE_DELAY_MS,
  topEdge = 0,
}: HoverCardProps) {
  const { theme } = useBlockKitConfig();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  const anchorRef = useRef<Element | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  // A press on the card's text takes the focus from what had it. That gets it back once the card
  // closes: sooner, WebKit would drop the text the press selects. After a press elsewhere it doesn't,
  // since that one took the focus away too.
  const heldFocus = useRef<Element | null>(null);
  useEffect(() => {
    if (open) {
      const onDown = (e: Event) => {
        if (!cardRef.current?.contains(e.target as Node)) heldFocus.current = null;
      };
      document.addEventListener("mousedown", onDown, true);
      return () => document.removeEventListener("mousedown", onDown, true);
    }
    const held = heldFocus.current;
    heldFocus.current = null;
    if (held instanceof HTMLElement && document.activeElement === document.body)
      held.focus({ preventScroll: true });
  }, [open]);

  useClientLayoutEffect(() => {
    if (!open) {
      setPosition(null);
      return;
    }
    const anchor = anchorRef.current;
    const card = cardRef.current;
    if (!anchor || !card) return;
    const a = anchor.getBoundingClientRect();
    const c = card.getBoundingClientRect();
    // Slack places its cards on whole pixels.
    const above = Math.round(a.top - GAP - c.height);
    const top =
      above >= topEdge || a.bottom + GAP + c.height > window.innerHeight ? above : a.bottom + GAP;
    const room = document.documentElement.clientWidth - EDGE - c.width;
    // Slack centres the card on the anchor and places it on a whole pixel: a link at x=119.421875 and
    // 82.296875px wide gets a 280px card at 21 (catalog/card-and-carousel/card-image-and-text@hover-link-1,
    // recaptured December 2026), where rounding its left edge and half width apart would give 20.
    const from = align === "start" ? Math.round(a.left) : a.left + a.width / 2 - c.width / 2;
    const left = Math.max(EDGE, Math.min(room, from));
    setPosition({ top: Math.round(top), left: Math.round(left) });
  }, [open, align, topEdge]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // Before anything else sees it, so a modal it's in stays open.
      e.preventDefault();
      setOpen(false);
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [open]);

  function show(anchor?: Element) {
    if (anchor) anchorRef.current = anchor;
    clearTimeout(timer.current);
    if (!open) timer.current = setTimeout(() => setOpen(true), showDelay);
  }

  function hide() {
    clearTimeout(timer.current);
    if (open) timer.current = setTimeout(() => setOpen(false), hideDelay);
  }

  const describedBy = open && describes ? id : undefined;
  const given = typeof children === "function" ? children(describedBy) : children;
  const props = given.props;
  const anchor = cloneElement(given, {
    onMouseEnter: (e: MouseEvent) => {
      props.onMouseEnter?.(e);
      show(e.currentTarget);
    },
    onMouseLeave: (e: MouseEvent) => {
      props.onMouseLeave?.(e);
      hide();
    },
    // A click on the anchor (following a link) puts the card away, as Slack's does, though the
    // pointer still rests on it (extra/fidelity/context/many-items@tab-link-1).
    onClick: (e: MouseEvent) => {
      props.onClick?.(e);
      clearTimeout(timer.current);
      setOpen(false);
    },
    "aria-describedby":
      typeof children === "function"
        ? props["aria-describedby"]
        : (describedBy ?? props["aria-describedby"]),
  });

  const card =
    open && typeof document !== "undefined"
      ? createPortal(
          <div
            className="sbk-root sbk-popover"
            data-theme={theme}
            style={position ?? { top: 0, left: 0, visibility: "hidden" }}
          >
            <div
              ref={cardRef}
              id={id}
              className={`sbk-hover-card${className ? ` ${className}` : ""}`}
              onMouseDown={() => {
                if (document.activeElement !== document.body)
                  heldFocus.current = document.activeElement;
              }}
              onMouseEnter={() => show()}
              onMouseLeave={hide}
            >
              {content}
            </div>
          </div>,
          document.body,
        )
      : null;

  return (
    <>
      {anchor}
      {card}
    </>
  );
}

/**
 * Addresses `safeUrl` drops that keep Slack's card, on a link that opens nothing. Slack draws it on
 * every link in mrkdwn and markdown, also one a browser doesn't follow. Two kinds are recorded:
 * - a host with a port (extra/fidelity/markdown/link-addresses@hover-link-8), where a name before the
 *   `:` reads as a scheme. A host without a dot is only `localhost`, so `javascript:1` and `data:80`
 *   aren't taken for one. An IP address matches too, but `safeUrl` keeps it as a relative URL.
 * - `//` after any other scheme (extra/section/link-schemes), except one that can run script.
 */
const CARD_WHEN_DROPPED =
  /^(?:(?:localhost|[a-z0-9-]+(?:\.[a-z0-9-]+)+):\d{1,5}(?:[/?#]|$)|(?!(?:javascript|data|vbscript):)[a-z][a-z0-9+.-]*:\/\/)/i;

/**
 * A link in mrkdwn or rich text, in Slack's link hover card: resting the pointer on it shows the
 * URL card (message/mrkdwn@hover-link-1). A URL `safeUrl` drops gets no card, unless `whenDropped`
 * and it's one of `CARD_WHEN_DROPPED`: then the card's "Open in new tab" opens nothing. The link
 * sits in a span that takes the pointer handlers, so an app's `linkComponent` doesn't have to
 * forward them.
 */
export function LinkHoverCard({
  url,
  whenDropped = false,
  children,
}: {
  url: string | undefined;
  whenDropped?: boolean;
  children: ReactNode;
}) {
  const href = safeUrl(url);
  if (url === undefined) return children;
  if (href === undefined && !(whenDropped && CARD_WHEN_DROPPED.test(url))) return children;
  return (
    <HoverCard content={<LinkCard url={trimUrl(url)} href={href} />} describes={false}>
      <span className="sbk-link-hover">{children}</span>
    </HoverCard>
  );
}

/**
 * Slack's link hover card (`urlHoverCardContainer`): a bold "Link" heading beside buttons to open
 * the URL in a new tab or copy it, over the URL as the payload wrote it.
 */
function LinkCard({ url, href }: { url: string; href: string | undefined }) {
  return (
    <div className="sbk-link-card">
      <div className="sbk-link-card__header">
        <div className="sbk-link-card__label">
          {/* Fitted to Slack's pixels at 16px: a slightly thinner line, 0.05px to the left. */}
          <LinkIcon strokeWidth="1.43" viewBox="0.06 0 20 20" />
          Link
        </div>
        {/* A press on a button would move the focus into the card, and lose it when the card closes. */}
        {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- keeps focus out */}
        <div
          className="sbk-link-card__actions"
          role="group"
          aria-label="Link actions"
          onMouseDown={(e) => e.preventDefault()}
        >
          <Tooltip label="Open in new tab">
            <button
              type="button"
              className="sbk-icon-button sbk-link-card__action"
              aria-label="Open in new tab"
              // The card is for the pointer and never takes focus, so Tab passes its buttons by.
              tabIndex={-1}
              onClick={() => {
                if (href !== undefined) window.open(href, "_blank", "noopener,noreferrer");
              }}
            >
              <NewWindowIcon />
            </button>
          </Tooltip>
          <Tooltip label="Copy link">
            <button
              type="button"
              className="sbk-icon-button sbk-link-card__action"
              aria-label="Copy link"
              tabIndex={-1}
              onClick={() => copyText(url)}
            >
              <CopyIcon width={20} height={20} />
            </button>
          </Tooltip>
        </div>
      </div>
      <span className="sbk-link-card__url">{url}</span>
    </div>
  );
}

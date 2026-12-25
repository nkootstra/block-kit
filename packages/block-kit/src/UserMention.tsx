import {
  type KeyboardEvent,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { useBlockKitConfig } from "./context";
import { Emoji } from "./emoji";
import { Link } from "./Link";
import { HiddenBlockContext } from "./openLayers";
import { imageUrl } from "./safeUrl";
import { Tooltip } from "./Tooltip";
import { useClientLayoutEffect } from "./useClientLayoutEffect";

export interface UserMentionProps {
  /** Slack user id, e.g. `U0123ABC`. */
  id: string;
  /** Display name, rendered as `@name`. */
  name: string;
}

function localTime(timeZone: string): string | undefined {
  try {
    return new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone });
  } catch {
    return undefined;
  }
}

/**
 * A resolved `@user` mention. Clicking it (or Enter/Space when focused) opens a profile card like
 * Slack's `p-member_profile_card` popover: avatar, names, title, status and local time, filled from
 * `resolvers.userProfile` and falling back to the display name alone.
 */
export function UserMention(props: UserMentionProps) {
  return <LabeledUserMention {...props} />;
}

/** {@link UserMention}, whose `label` can stand in for `@name`: the same text, partly highlighted. */
export function LabeledUserMention({
  id,
  name,
  label = `@${name}`,
}: UserMentionProps & { label?: ReactNode }) {
  const { resolvers, theme, mentionHref } = useBlockKitConfig();
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  const anchorRef = useRef<HTMLSpanElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const cardId = useId();

  // A message update can hide the block it stands in. The card closes, as a menu does.
  const hidden = useContext(HiddenBlockContext);
  useClientLayoutEffect(() => {
    if (hidden) setOpen(false);
  }, [hidden]);

  useClientLayoutEffect(() => {
    if (!open) {
      setPosition(null);
      return;
    }
    const anchor = anchorRef.current?.getBoundingClientRect();
    const card = cardRef.current?.getBoundingClientRect();
    if (!anchor || !card) return;
    const gap = 4;
    const below = anchor.bottom + gap;
    const top =
      below + card.height <= window.innerHeight || anchor.top - gap - card.height < 0
        ? below
        : anchor.top - gap - card.height;
    const left = Math.min(Math.max(8, anchor.left), window.innerWidth - card.width - 8);
    setPosition({ top, left });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (anchorRef.current?.contains(target) || cardRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") {
        // Before anything else sees it, so a modal it's in stays open.
        e.preventDefault();
        setOpen(false);
        anchorRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      setOpen((o) => !o);
    }
  }

  const profile = open ? (resolvers.userProfile?.(id) ?? { name }) : undefined;
  const time = profile?.timeZone ? localTime(profile.timeZone) : undefined;
  const href = profile ? mentionHref?.({ type: "user", id }) : undefined;

  return (
    <>
      <span
        ref={anchorRef}
        className="sbk-mention sbk-mention--user"
        role="button"
        tabIndex={0}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? cardId : undefined}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={onKeyDown}
      >
        {label}
      </span>
      {profile &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={cardRef}
            id={cardId}
            role="dialog"
            aria-label={profile.name}
            className="sbk-root sbk-profile-card"
            data-theme={theme}
            style={
              position
                ? { top: position.top, left: position.left }
                : { top: 0, left: 0, visibility: "hidden" }
            }
          >
            {imageUrl(profile.avatarUrl) ? (
              <img className="sbk-profile-card__avatar" src={imageUrl(profile.avatarUrl)} alt="" />
            ) : (
              <span
                className="sbk-profile-card__avatar sbk-profile-card__avatar--placeholder"
                aria-hidden="true"
              >
                {profile.name.charAt(0).toUpperCase()}
              </span>
            )}
            <div className="sbk-profile-card__body">
              <div className="sbk-profile-card__name">
                {href === undefined ? (
                  profile.name
                ) : (
                  <Link className="sbk-profile-card__name-link" href={href}>
                    {profile.name}
                  </Link>
                )}
                {profile.pronouns && (
                  <span className="sbk-profile-card__pronouns">{profile.pronouns}</span>
                )}
              </div>
              {profile.realName && profile.realName !== profile.name && (
                <div className="sbk-profile-card__secondary">{profile.realName}</div>
              )}
              {profile.title && <div className="sbk-profile-card__secondary">{profile.title}</div>}
              {profile.status && (profile.status.emoji || profile.status.text) && (
                <div className="sbk-profile-card__status">
                  {profile.status.emoji && <Emoji name={profile.status.emoji} size={16} />}
                  {profile.status.text}
                </div>
              )}
              {time && <div className="sbk-profile-card__time">{time} local time</div>}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

/**
 * A user group mention no resolver names: Slack draws the same empty outline as for a user that
 * doesn't exist, with an "Unavailable user group info" tooltip, before and after its lookups settle
 * (extra/fidelity/rich-text-rich-text-list/many-items@hover-mention-2, message/mrkdwn).
 */
export function UnavailableUsergroup() {
  return (
    <Tooltip label="Unavailable user group info">
      <span className="sbk-mention--missing" aria-label="Unavailable user group" />
    </Tooltip>
  );
}

/**
 * A user mention no resolver names, with a "Private user info" tooltip while the pointer rests on
 * it (extra/fidelity/data-table/mixed@hover-mention-1). Without a `resolvers.user` the lookup
 * counts as pending: Slack's grey `c-missing_text--unknown` skeleton. When `resolvers.user` is
 * given and doesn't know the id, the user doesn't exist: Slack's empty
 * `c-missing_text--non-existent` outline, which replaces the skeleton once its lookup settles
 * (extra/fidelity/rich-text-rich-text-list/many-items).
 */
export function PrivateUser({ id }: { id: string }) {
  const looksUp = useBlockKitConfig().resolvers.user !== undefined;
  return (
    <Tooltip label="Private user info">
      <span
        className={looksUp ? "sbk-mention--missing" : "sbk-mention--unresolved"}
        aria-label={`@${id}`}
      />
    </Tooltip>
  );
}

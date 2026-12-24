import type { ReactNode } from "react";
import { Element } from "../elements/Element";
import { Text, type TextObject } from "../Text";
import { Tooltip } from "../Tooltip";
import type { BlockProps, Json } from "../types";
import { asObject, asString, objectsIn, own } from "../payloadValues";
import { imageUrl } from "../safeUrl";
import { useImageSource } from "../useImageSource";

/**
 * Icons for the `slack_icon` names Slack's card can show, in a 20-unit box. Our own drawings, built
 * from simple shapes and tuned by comparing their pixels with Slack's in the reference snapshots
 * (`extra/fidelity/slack-icon/mixed`); none copies Slack's.
 */
const SLACK_ICONS: Record<string, ReactNode> = {
  calendar: (
    <>
      <rect
        x="3.2"
        y="3.15"
        width="13.6"
        height="13.55"
        rx="1.45"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <rect x="3.2" y="6.05" width="13.6" height="1.4" fill="currentColor" />
      <rect x="9.37" y="8.64" width="1.26" height="1.26" fill="currentColor" />
      <rect x="12.6" y="8.64" width="1.26" height="1.26" fill="currentColor" />
      <rect x="6.14" y="11.14" width="1.26" height="1.26" fill="currentColor" />
      <rect x="9.37" y="11.14" width="1.26" height="1.26" fill="currentColor" />
      <rect x="12.6" y="11.14" width="1.26" height="1.26" fill="currentColor" />
      <rect x="6.14" y="13.64" width="1.26" height="1.26" fill="currentColor" />
      <rect x="9.37" y="13.64" width="1.26" height="1.26" fill="currentColor" />
      <rect x="12.6" y="13.64" width="1.26" height="1.26" fill="currentColor" />
    </>
  ),
  bug: (
    <>
      <path
        d="M4.61 11.2C4.61 8.14 7.02 5.66 10 5.66S15.39 8.14 15.39 11.2C14.89 14.63 12.98 16.74 10 16.74S5.11 14.63 4.61 11.2Z"
        stroke="currentColor"
        strokeWidth="1.52"
      />
      <path
        d="M7.61 6.59V4.3Q7.61 3.34 8.57 3.34H11.43Q12.39 3.34 12.39 4.3V6.59Z"
        fill="currentColor"
      />
      <path
        d="M9.27 3.34L7.97 1.98M10.73 3.34L12.03 1.98M5.41 8.61L3.33 5.97M14.59 8.61L16.67 5.97M5.03 10.76Q2.86 11.48 1.8 12.58M14.97 10.76Q17.14 11.48 18.2 12.58M5.22 15.06L3.72 17.58M14.78 15.06L16.28 17.58"
        stroke="currentColor"
        strokeWidth="1.69"
        strokeLinecap="round"
      />
    </>
  ),
  lightbulb: (
    <>
      <path
        d="M8.04 14.44V12.83L5.37 9.69A5.31 5.31 0 1 1 14.63 9.69L11.96 12.83V14.44Q11.96 15.25 11.15 15.25H8.85Q8.04 15.25 8.04 14.44Z"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <path d="M8.7 18.3H11.3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </>
  ),
  "star-filled": (
    <polygon
      points="10 3 12.1 7.55 17 8.21 13.33 11.58 14.64 16.89 10 14 5.36 16.89 6.67 11.58 3 8.21 7.9 7.55"
      fill="currentColor"
      stroke="currentColor"
      strokeWidth="3.15"
      strokeLinejoin="round"
    />
  ),
  warning: (
    <>
      <path
        d="M11.9 4.41L17.36 13.5Q19.5 17.05 15.23 17.05H4.78Q0.5 17.05 2.64 13.5L8.1 4.41Q10 1.25 11.9 4.41Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <rect x="9.25" y="6.7" width="1.5" height="5" rx="0.75" fill="currentColor" />
      <circle cx="10" cy="13.7" r="0.97" fill="currentColor" />
    </>
  ),
  rocket: (
    <g transform="translate(10.92 9) rotate(45)">
      <path
        d="M0 -9.09Q3.3 -6.53 3.25 -2.69V1.75Q4.25 2.2 4.93 3.41V5.93Q4.93 6.7 4.29 6.7Q0 5.55 -4.29 6.7Q-4.93 6.7 -4.93 5.93V3.41Q-4.25 2.2 -3.25 1.75V-2.69Q-3.3 -6.53 0 -9.09Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <circle cy="-3.11" r="1.21" fill="currentColor" />
      <path
        d="M1.09 7.84C2.73 8.69 2.03 11.98 0.18 12.89C-1.8 11.62 -2.85 9.3 -0.93 7.83L-0.3 10.16Z"
        fill="currentColor"
      />
    </g>
  ),
};

/** A card's `icon` (an image element) or `slack_icon` (one of Slack's inline icons, by name). */
function CardIcon({ icon, slackIcon }: { icon?: Json; slackIcon?: Json }) {
  const source = useImageSource();
  if (icon && icon.type === "image") {
    return (
      <img
        className="sbk-card__icon"
        src={imageUrl(source(icon))}
        alt={asString(icon.alt_text) ?? ""}
      />
    );
  }
  if (slackIcon) {
    const name = asString(slackIcon.name) ?? "";
    const glyph = own(SLACK_ICONS, name);
    if (glyph) {
      return (
        <span className="sbk-card__icon sbk-card__icon--slack">
          <svg viewBox="0 0 20 20" width="24" height="24" fill="none" aria-hidden="true">
            {glyph}
          </svg>
        </span>
      );
    }
    // An icon we have no glyph for: a neutral badge stands in, named on hover.
    return (
      <Tooltip label={name}>
        <span className="sbk-card__icon sbk-card__icon--fallback">
          <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
            <circle cx="10" cy="10" r="9" fill="none" stroke="currentColor" strokeWidth="1.5" />
          </svg>
        </span>
      </Tooltip>
    );
  }
  return null;
}

/**
 * Renders one `card` block. Also used by `Carousel` for its `elements[]`, since a carousel is a
 * horizontally-scrolling row of the same card content.
 */
export function Card({ block, blockId }: BlockProps) {
  const source = useImageSource();
  const json = block as Json;
  const icon = asObject<Json>(json.icon);
  const slackIcon = asObject<Json>(json.slack_icon);
  const title = json.title as TextObject | undefined;
  const subtitle = json.subtitle as TextObject | undefined;
  const heroImage = asObject<Json>(json.hero_image);
  const body = json.body as TextObject | undefined;
  const subtext = json.subtext as TextObject | undefined;
  const actions = objectsIn<Json>(json.actions);
  const danger = actions.filter((action) => action.style === "danger");
  const rest = [
    ...actions.filter((action) => action.style !== "danger" && action.style !== "primary"),
    ...actions.filter((action) => action.style === "primary"),
  ];
  const split = actions.length >= 3 && danger.length > 0;

  return (
    <div className="sbk-card">
      <div className="sbk-card__box">
        <div className="sbk-card__content">
          {heroImage && (
            <img
              className="sbk-card__hero"
              src={imageUrl(source(heroImage))}
              alt={asString(heroImage.alt_text) ?? ""}
            />
          )}
          {(icon || slackIcon || title || subtitle) && (
            <div className="sbk-card__header">
              <CardIcon icon={icon} slackIcon={slackIcon} />
              {(title || subtitle) && (
                <div className="sbk-card__titles">
                  {/* Emoji here are as large as the text (extra/fidelity/text-object/emoji-in-blocks). */}
                  {title && (
                    <div className="sbk-card__title">
                      <Text text={title} emojiSize={15} />
                    </div>
                  )}
                  {subtitle && (
                    <div className="sbk-card__subtitle">
                      <Text text={subtitle} emojiSize={13} />
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
          {body && (
            <div className="sbk-card__body">
              <Text text={body} />
            </div>
          )}
          {subtext && (
            <div className="sbk-card__subtext">
              <Text text={subtext} />
            </div>
          )}
          {actions.length > 0 && (
            <div className="sbk-card__actions">
              {/* Measured in Block Kit Builder (14 November 2026; card-actions-and-content,
                  card-with-three-actions, extra/fidelity/card/mixed): Slack orders a card's buttons
                  danger, default, primary, each keeping the payload's order. With three buttons
                  the danger ones fill a group on the left; with fewer, all sit together on the
                  right. */}
              {split && (
                <div className="sbk-card__actions-start">
                  {danger.map((action, i) => (
                    <Element
                      key={asString(action.action_id) ?? i}
                      element={action}
                      blockId={blockId}
                    />
                  ))}
                </div>
              )}
              {[...(split ? [] : danger), ...rest].map((action, i) => (
                <Element key={asString(action.action_id) ?? i} element={action} blockId={blockId} />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

import { Element } from "../elements/Element";
import { useVisibleTo } from "../elements/useVisibleTo";
import { Text, type TextObject } from "../Text";
import { Tooltip } from "../Tooltip";
import type { BlockProps, Json } from "../types";
import { asObject, asString, objectsIn, own } from "../payloadValues";
import { imageUrl } from "../safeUrl";
import { SLACK_ICONS } from "./slackIcons";
import { useImageSource } from "../useImageSource";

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
  const actions = objectsIn<Json>(json.actions).filter(useVisibleTo());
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

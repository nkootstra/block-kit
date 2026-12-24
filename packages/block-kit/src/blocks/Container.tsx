import type { PlainTextElement } from "@slack/types";
import { useState } from "react";
import { Collapse } from "../data/Collapse";
import { SortCaretIcon } from "../data/icons";
import { asObject, asString, objectsIn } from "../payloadValues";
import { imageUrl } from "../safeUrl";
import { shortcodeText, typedText } from "../emoji/EmojiText";
import { Text, TextKeepingEmoji, type TextObject } from "../Text";
import type { BlockProps, Json } from "../types";
import { Block } from "./Block";
import { InContainerContext, NestedContext } from "./containerContext";

const WIDTHS = ["narrow", "standard", "wide", "full"];

/**
 * A bordered, optionally-collapsible group of child blocks with a header (icon/title/subtitle).
 * `width` caps the card (narrow/standard/wide); `full` spans the whole message column.
 */
export function Container({ block }: BlockProps) {
  const json = block as Json;
  const title = json.title as TextObject | undefined;
  const name = shortcodeText(title as PlainTextElement | undefined);
  const subtitle = json.subtitle as TextObject | undefined;
  // Slack draws no icon here for a `slack_file`, unlike a card (extra/context/slack-file).
  const image = asObject<Json>(json.icon);
  const icon = image?.slack_file ? undefined : image;
  const isCollapsible = json.is_collapsible === true;
  const width = WIDTHS.includes(json.width as string) ? (json.width as string) : "standard";
  const hasHeaderDivider = json.has_header_divider === true;
  const children = objectsIn<Json>(json.child_blocks);
  const [collapsed, setCollapsed] = useState(isCollapsible && json.default_collapsed === true);

  const hasHeader = Boolean(title || subtitle || icon || isCollapsible);

  const header = hasHeader && (
    <div className="sbk-container__titles">
      {icon && (
        <img
          className="sbk-container__icon"
          src={imageUrl(icon.image_url)}
          alt={asString(icon.alt_text) ?? ""}
        />
      )}
      <div className="sbk-container__title-col">
        {title && (
          <span className="sbk-container__title">
            {title.type === "mrkdwn" ? (
              <Text text={title} ownDirection={false} />
            ) : (
              <span className="sbk-plain-text" data-text={typedText(title as PlainTextElement)}>
                {name}
              </span>
            )}
          </span>
        )}
        {subtitle && (
          <span className="sbk-container__subtitle">
            {/* Only a mrkdwn one takes its own direction (extra/fidelity/text-object/emoji-in-blocks). */}
            <TextKeepingEmoji text={subtitle} ownDirection={subtitle.type === "mrkdwn"} />
          </span>
        )}
      </div>
      {isCollapsible && (
        <span
          className={`sbk-container__chevron${collapsed ? " sbk-container__chevron--collapsed" : ""}`}
        >
          <SortCaretIcon size={15} />
        </span>
      )}
    </div>
  );

  const body = (
    <div className="sbk-container__body">
      <InContainerContext.Provider value={true}>
        <NestedContext.Provider value={true}>
          {children.map((child, i) => (
            <Block key={asString(child.block_id) ?? i} block={child} index={i} />
          ))}
        </NestedContext.Provider>
      </InContainerContext.Provider>
    </div>
  );

  return (
    <div
      className={`sbk-container sbk-container--${width}`}
      // Slack names a container by its title, in every recording of one.
      {...(name ? { role: "group", "aria-label": name } : {})}
    >
      {isCollapsible ? (
        <button
          type="button"
          className="sbk-container__header sbk-container__header--button"
          aria-expanded={!collapsed}
          onClick={() => setCollapsed((v) => !v)}
        >
          {header}
        </button>
      ) : (
        hasHeader && (
          <div
            className={`sbk-container__header${hasHeaderDivider ? " sbk-container__header--divider" : ""}`}
          >
            {header}
          </div>
        )
      )}
      {isCollapsible ? (
        <Collapse open={!collapsed} className="sbk-container__collapse">
          {body}
        </Collapse>
      ) : (
        body
      )}
    </div>
  );
}

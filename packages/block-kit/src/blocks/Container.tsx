import type { RichTextBlock } from "@slack/types";
import { useState } from "react";
import { Collapse } from "../data/Collapse";
import { SortCaretIcon } from "../data/icons";
import { asObject, asString, objectsIn } from "../payloadValues";
import { imageUrl } from "../safeUrl";
import { Text, type TextObject } from "../Text";
import type { BlockProps, Json } from "../types";
import { Block } from "./Block";
import { InContainerContext } from "./containerContext";
import { InlineRichText } from "./RichText";

const WIDTHS = ["narrow", "standard", "wide", "full"];

/**
 * The name Slack gives a container with a rich text title: its text, with an emoji as its shortcode
 * (extra/fidelity/container/rich-text-title). What it writes for a mention or a date isn't recorded.
 */
function richTextName(title: Json): string {
  return objectsIn<Json>(title.elements)
    .flatMap((section) => objectsIn<Json>(section.elements))
    .map((el) => (el.type === "emoji" ? `:${asString(el.name) ?? ""}:` : (asString(el.text) ?? "")))
    .join("");
}

/**
 * A bordered, optionally-collapsible group of child blocks with a header (icon/title/subtitle).
 * `width` caps the card (narrow/standard/wide); `full` spans the whole message column.
 */
export function Container({ block }: BlockProps) {
  const json = block as Json;
  const title = json.title as TextObject | undefined;
  // Slack shows the rich text title when a container has both.
  const richTitle = asObject<Json>(json.rich_text_title);
  const name = richTitle && richTextName(richTitle);
  const subtitle = json.subtitle as TextObject | undefined;
  const icon = asObject<Json>(json.icon);
  const isCollapsible = json.is_collapsible === true;
  const width = WIDTHS.includes(json.width as string) ? (json.width as string) : "standard";
  const hasHeaderDivider = json.has_header_divider === true;
  const children = objectsIn<Json>(json.child_blocks);
  const [collapsed, setCollapsed] = useState(isCollapsible && json.default_collapsed === true);

  const hasHeader = Boolean(title || richTitle || subtitle || icon || isCollapsible);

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
        {(richTitle || title) && (
          <span className="sbk-container__title">
            {richTitle ? (
              <InlineRichText value={richTitle as unknown as RichTextBlock} />
            ) : (
              title && <Text text={title} ownDirection={false} />
            )}
          </span>
        )}
        {subtitle && (
          <span className="sbk-container__subtitle">
            {/* Only a mrkdwn one takes its own direction (extra/fidelity/container/rich-text-title). */}
            <Text text={subtitle} ownDirection={subtitle.type === "mrkdwn"} />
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
        {children.map((child, i) => (
          <Block key={asString(child.block_id) ?? i} block={child} index={i} />
        ))}
      </InContainerContext.Provider>
    </div>
  );

  return (
    <div
      className={`sbk-container sbk-container--${width}`}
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

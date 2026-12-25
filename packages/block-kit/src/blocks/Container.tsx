import type { PlainTextElement, RichTextBlock } from "@slack/types";
import { useMemo, useState } from "react";
import { Collapse } from "../data/Collapse";
import { SortCaretIcon } from "../data/icons";
import { asObject, asString, objectsIn } from "../payloadValues";
import { imageUrl } from "../safeUrl";
import { shortcodeText, typedText } from "../emoji/EmojiText";
import { Text, TextKeepingEmoji, type TextObject } from "../Text";
import type { BlockProps, Json } from "../types";
import { useBlockKitConfig } from "../context";
import { Block } from "./Block";
import { InContainerContext, NestedContext } from "./containerContext";
import { inputIdsIn } from "./heldBlocks";
import { InlineRichText } from "./RichText";
import { richTextName } from "./richTextName";
import { useOpenForErrors } from "./useOpenForErrors";

const WIDTHS = ["narrow", "standard", "wide", "full"];

/**
 * A bordered, optionally-collapsible group of child blocks with a header (icon/title/subtitle).
 * `width` caps the card (narrow/standard/wide); `full` spans the whole message column.
 */
export function Container({ block, blockId }: BlockProps) {
  const json = block as Json;
  const title = json.title as TextObject | undefined;
  const config = useBlockKitConfig();
  // Slack shows the rich text title when a container has both. One that draws nothing doesn't count.
  const richText = asObject<Json>(json.rich_text_title);
  const richName = richText && richTextName(richText, config);
  const plainName = shortcodeText(title as PlainTextElement | undefined);
  const name = richName || plainName;
  const subtitle = json.subtitle as TextObject | undefined;
  // Slack draws no icon here for a `slack_file`, unlike a card (extra/context/slack-file).
  const image = asObject<Json>(json.icon);
  const icon = image?.slack_file ? undefined : image;
  const isCollapsible = json.is_collapsible === true;
  const width = WIDTHS.includes(json.width as string) ? (json.width as string) : "standard";
  const hasHeaderDivider = json.has_header_divider === true;
  const children = objectsIn<Json>(json.child_blocks);
  const [collapsed, setCollapsed] = useState(isCollapsible && json.default_collapsed === true);
  const inputIds = useMemo(() => inputIdsIn(json, blockId), [json, blockId]);
  useOpenForErrors(inputIds, () => setCollapsed(false));

  const hasHeader = Boolean(title || richName || subtitle || icon || isCollapsible);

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
        {(richName || title) && (
          <span className="sbk-container__title">
            {richName ? (
              <InlineRichText value={richText as unknown as RichTextBlock} />
            ) : title?.type === "mrkdwn" ? (
              <Text text={title} ownDirection={false} />
            ) : (
              <span className="sbk-plain-text" data-text={typedText(title as PlainTextElement)}>
                {plainName}
              </span>
            )}
          </span>
        )}
        {subtitle && (
          <span className="sbk-container__subtitle">
            {/* Only a mrkdwn one takes its own direction (extra/fidelity/text-object/emoji-in-blocks). */}
            <TextKeepingEmoji
              text={subtitle}
              ownDirection={subtitle.type === "mrkdwn"}
              lineBreaks={false}
            />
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
        <NestedContext.Provider value="container">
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
      // A date in the name depends on the moment and the time zone, as in DateText.
      suppressHydrationWarning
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
        <Collapse
          open={!collapsed}
          className="sbk-container__collapse"
          // A view's state lists every element with a value, those in a collapsed container too.
          keepMounted={config.surface !== "message"}
        >
          {body}
        </Collapse>
      ) : (
        body
      )}
    </div>
  );
}

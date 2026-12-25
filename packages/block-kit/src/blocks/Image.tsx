import { asObject, asString } from "../payloadValues";
import { safeUrl } from "../safeUrl";
import type { ImageBlock } from "@slack/types";
import { useContext, useRef, useState } from "react";
import { useBlockKitConfig } from "../context";
import { ImageActions } from "../data/HoverActions";
import { Text } from "../Text";
import { Tooltip } from "../Tooltip";
import type { BlockProps, Json } from "../types";
import { NestedContext } from "./containerContext";
import { useSlackImageSize } from "./imageSize";
import { MediaCaret } from "./MediaCaret";

/**
 * `image_url` renders directly. `slack_file` references a file in a workspace's file store, which
 * the app resolves through `resolvers.slackFile` (e.g. with `files.info`); a resolved file renders
 * like an `image_url`, and without a resolver (or for a file it doesn't know) the documented
 * fallback shows instead (alt text in a placeholder box) rather than a broken `<img>`.
 *
 * Slack always shows a title row above the image with an expand caret and a "(N kB)" file-size
 * caption, the size coming from the file's bytes. We show it when a resolver gives the size
 * (`slackFile` for a workspace file, `imageSize` for an `image_url`); we don't download the image
 * to measure it, so without one the row keeps its height and spacing without the caption.
 *
 * An image is at most 600 x 400 in a message and on the Home tab, and 464 x 464 in a modal
 * (imageSize.ts). Slack draws a workspace file from its 800px thumbnail at 2x, so a resolved
 * `slack_file` is at most 400 x 400.
 *
 * The caret is a toggle, as in Slack: pressing it hides the image (instantly, no animation) and
 * leaves only the title row, and pressing it again brings the image back.
 *
 * In a modal and on the Home tab Slack has none of that row: the title stands below the image,
 * without a size or a caret (extra/modal/common-blocks, extra/home/common-blocks).
 */
export function Image({ block }: BlockProps<ImageBlock>) {
  const json = block as unknown as Json;
  const directUrl = "image_url" in block ? (block.image_url ?? undefined) : undefined;
  const slackFile = asObject<{ url?: string; id?: string }>(json.slack_file);
  const altText = asString(block.alt_text);
  const { resolvers, surface } = useBlockKitConfig();
  const parent = useContext(NestedContext);
  // Straight in a view, or in a container on the Home tab (extra/home/container-media). Slack refuses a
  // container in a modal, and an image in a callout or a layout of a view isn't recorded.
  const inView =
    surface !== "message" && (!parent || (parent === "container" && surface === "home"));
  const resolved = slackFile ? resolvers.slackFile?.(slackFile) : undefined;
  // The URL goes into a CSS `url()` as well as `src`: only a string that is a safe URL does.
  const imageUrl = safeUrl(directUrl ?? resolved?.url, { image: true });
  const [expanded, setExpanded] = useState(true);
  const toggleRef = useRef<HTMLButtonElement>(null);
  // "Hide image" in the hover menu does what the caret does; the menu goes with the image, so focus
  // moves to the caret that brings it back. A container has no caret, and there Slack leaves the image
  // and gives the focus back to the button of the menu (catalog/container/with-image@menu-hide).
  const inContainer = parent === "container";
  const hide = () => {
    if (inContainer) return;
    setExpanded(false);
    toggleRef.current?.focus();
  };
  const isFile = directUrl === undefined && imageUrl !== undefined;
  const sized = useSlackImageSize(
    imageUrl,
    isFile ? "file" : inView && surface === "modal" ? "modal" : "image",
  );
  const size = directUrl !== undefined ? resolvers.imageSize?.(directUrl) : resolved?.size;

  const title = block.title && (
    <span className="sbk-image__title-text">
      <Text text={block.title} />
    </span>
  );

  const frame = expanded && (
    <div
      className={`sbk-image__frame sbk-hover-actions-host${imageUrl && !sized.style ? " sbk-image__frame--loading" : ""}`}
      style={imageUrl ? { backgroundImage: `url(${JSON.stringify(imageUrl)})` } : undefined}
    >
      {imageUrl ? (
        // Slack shows the alt text over an image block, wherever it stands (alt-tooltip). There the image
        // is a link, so the focus shows it too; ours is no link and takes no focus.
        <Tooltip label={altText?.trim() ? altText : undefined}>
          <img {...sized} className="sbk-image__img" src={imageUrl} alt={altText} />
        </Tooltip>
      ) : (
        <div className="sbk-image__fallback" role="img" aria-label={altText}>
          <span className="sbk-image__fallback-text">
            {slackFile ? "Slack file image unavailable" : altText}
          </span>
        </div>
      )}
      {imageUrl && <ImageActions url={imageUrl} onHide={inView ? undefined : hide} />}
    </div>
  );

  return (
    <figure
      className={`sbk-image${isFile ? " sbk-image--file" : ""}${inView ? " sbk-image--view" : ""}`}
    >
      {/* In a container of a message Slack leaves out the row's size and caret, and the row of an image
          without a title (extra/fidelity/container/images, catalog/container/with-image). */}
      {imageUrl && inContainer && !inView && title && (
        <div className="sbk-image__title">{title}</div>
      )}
      {imageUrl && !inContainer && !inView && (
        <div className="sbk-image__title">
          {title}
          <span className="sbk-image__trigger">
            {/* Slack's caret follows the caption with no space; without a caption, a space keeps
                it off the title. */}
            {size !== undefined ? ` (${formatFileSize(size)})` : " "}
            <Tooltip label="Image preview">
              <button
                ref={toggleRef}
                type="button"
                className="sbk-icon-button sbk-image__toggle"
                aria-label="Image preview"
                aria-expanded={expanded}
                onClick={() => setExpanded((value) => !value)}
              >
                <MediaCaret
                  direction={expanded ? "down" : "right"}
                  className={
                    expanded ? "sbk-image__caret" : "sbk-image__caret sbk-image__caret--collapsed"
                  }
                />
              </button>
            </Tooltip>
          </span>
        </div>
      )}
      {inView ? (
        <div className={`sbk-image__view${title ? "" : " sbk-image__view--untitled"}`}>
          {frame}
          {title && <div className="sbk-image__title">{title}</div>}
        </div>
      ) : (
        frame
      )}
    </figure>
  );
}

/**
 * Slack's file-size caption: whole decimal kilobytes, as measured ("(400 kB)" for 400,401 bytes),
 * and bytes below one ("(598 B)", extra/fidelity/layout/aligned-blocks).
 * Larger files read in megabytes with one decimal; no Builder sample shows that case.
 */
function formatFileSize(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  const kb = bytes / 1000;
  return kb < 1000 ? `${Math.round(kb)} kB` : `${(kb / 1000).toFixed(1)} MB`;
}

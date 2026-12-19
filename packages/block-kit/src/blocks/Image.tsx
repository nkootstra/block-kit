import { asObject, asString } from "../payloadValues";
import { safeUrl } from "../safeUrl";
import type { ImageBlock } from "@slack/types";
import { useRef, useState } from "react";
import { useBlockKitConfig } from "../context";
import { ImageActions } from "../data/HoverActions";
import { Text } from "../Text";
import { Tooltip } from "../Tooltip";
import type { BlockProps, Json } from "../types";

/**
 * The caret Slack shows after an image's file-size caption: its inline `caret-down-filled` icon
 * while the image is shown and `caret-right-filled` while it is hidden, a 20 unit box drawn at
 * 14px in a 24px icon button (since 18 December 2026; before, a 15px link-blue caret).
 */
const CARET_PATHS = {
  down: "M13.75 7.25h-7.5a.75.75 0 0 0-.576 1.23l3.75 4.5a.75.75 0 0 0 1.152 0l3.75-4.5a.75.75 0 0 0-.576-1.23",
  right:
    "M13.22 9.423a.75.75 0 0 1 .001 1.151l-4.49 3.755a.75.75 0 0 1-1.231-.575V6.25a.75.75 0 0 1 1.23-.575z",
};

function ExpandCaret({ expanded }: { expanded: boolean }) {
  return (
    <svg
      className={expanded ? "sbk-image__caret" : "sbk-image__caret sbk-image__caret--collapsed"}
      viewBox="0 0 20 20"
      aria-hidden="true"
    >
      <path
        fill="currentColor"
        fillRule={expanded ? "evenodd" : undefined}
        clipRule={expanded ? "evenodd" : undefined}
        d={expanded ? CARET_PATHS.down : CARET_PATHS.right}
      />
    </svg>
  );
}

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
 * Slack draws a workspace file from its 800px thumbnail at 2x, so a resolved `slack_file` shows at
 * most 400 x 400; an `image_url` fills the message's width.
 *
 * The caret is a toggle, as in Slack: pressing it hides the image (instantly, no animation) and
 * leaves only the title row, and pressing it again brings the image back.
 */
export function Image({ block }: BlockProps<ImageBlock>) {
  const json = block as unknown as Json;
  const directUrl = "image_url" in block ? block.image_url : undefined;
  const slackFile = asObject<{ url?: string; id?: string }>(json.slack_file);
  const altText = asString(block.alt_text);
  const { resolvers } = useBlockKitConfig();
  const resolved = slackFile ? resolvers.slackFile?.(slackFile) : undefined;
  // The URL goes into a CSS `url()` as well as `src`: only a string that is a safe URL does.
  const imageUrl = safeUrl(directUrl ?? resolved?.url, { image: true });
  const [expanded, setExpanded] = useState(true);
  const toggleRef = useRef<HTMLButtonElement>(null);
  // "Hide image" in the hover menu does what the caret does; the menu goes with the image, so focus
  // moves to the caret that brings it back.
  const hide = () => {
    setExpanded(false);
    toggleRef.current?.focus();
  };
  const isFile = directUrl === undefined && imageUrl !== undefined;
  const size = directUrl !== undefined ? resolvers.imageSize?.(directUrl) : resolved?.size;

  return (
    <figure className={isFile ? "sbk-image sbk-image--file" : "sbk-image"}>
      {imageUrl && (
        <div className="sbk-image__title">
          {block.title && (
            <span className="sbk-image__title-text">
              <Text text={block.title} />
            </span>
          )}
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
                <ExpandCaret expanded={expanded} />
              </button>
            </Tooltip>
          </span>
        </div>
      )}
      {expanded && (
        <div
          className="sbk-image__frame sbk-hover-actions-host"
          style={imageUrl ? { backgroundImage: `url(${JSON.stringify(imageUrl)})` } : undefined}
        >
          {imageUrl ? (
            <img className="sbk-image__img" src={imageUrl} alt={altText} />
          ) : (
            <div className="sbk-image__fallback" role="img" aria-label={altText}>
              <span className="sbk-image__fallback-text">
                {slackFile ? "Slack file image unavailable" : altText}
              </span>
            </div>
          )}
          {imageUrl && <ImageActions url={imageUrl} onHide={hide} />}
        </div>
      )}
    </figure>
  );
}

/**
 * Slack's file-size caption: whole decimal kilobytes, as measured ("(400 kB)" for 400,401 bytes).
 * Larger files read in megabytes with one decimal; no Builder sample shows that case.
 */
function formatFileSize(bytes: number): string {
  const kb = bytes / 1000;
  return kb < 1000 ? `${Math.round(kb)} kB` : `${(kb / 1000).toFixed(1)} MB`;
}

import { Text, type TextObject } from "../Text";
import { asString } from "../payloadValues";
import { imageUrl } from "../safeUrl";
import type { BlockProps, Json } from "../types";
import { Link } from "../Link";
import { MediaCaret } from "./MediaCaret";

/**
 * The play pill's triangle, pointing right. Our own drawing, tuned against Slack's pixels: a
 * triangle filled and stroked in the text color, so the stroke's round joins round its corners.
 */
function PlayIcon() {
  return (
    <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
      <path
        d="M4.14 3.03L16.49 10L4.14 16.97Z"
        fill="currentColor"
        stroke="currentColor"
        strokeWidth={3.29}
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * A video preview: author/provider row, description, title link, and a thumbnail with Slack's
 * "Video" play pill. We render the thumbnail rather than an embedded player — `video_url` is opened in a
 * new tab, matching how a message-surface preview behaves before the player is expanded.
 */
export function Video({ block }: BlockProps) {
  const json = block as Json;
  const title = json.title as TextObject | undefined;
  const titleUrl = typeof json.title_url === "string" ? json.title_url : undefined;
  const description = json.description as TextObject | undefined;
  const authorName = typeof json.author_name === "string" ? json.author_name : undefined;
  const providerName = typeof json.provider_name === "string" ? json.provider_name : undefined;
  const providerIcon = imageUrl(json.provider_icon_url);
  const thumbnailUrl = imageUrl(json.thumbnail_url);
  const altText =
    typeof json.alt_text === "string" ? json.alt_text : (asString(title?.text) ?? "video");

  return (
    <div className="sbk-video">
      {/* Without an author, Slack leaves out the provider too (extra/fidelity/video/bylines). */}
      {authorName && (
        <div className="sbk-video__byline">
          {providerIcon && <img className="sbk-video__provider-icon" src={providerIcon} alt="" />}
          {providerName && <span className="sbk-video__provider">{providerName}</span>}
          {providerName && <span className="sbk-video__separator"> | </span>}
          {/* An author alone is as bold as a provider (extra/fidelity/video/bylines). */}
          <span className={providerName ? "sbk-video__author" : "sbk-video__provider"}>
            {authorName}
          </span>
        </div>
      )}
      {description && (
        <div className="sbk-video__description">
          <Text text={description} lineBreaks={false} />
        </div>
      )}
      {title && (
        <div className="sbk-video__title">
          {/* `Text` isolates the title, as Slack does, so its last word can't be split from the caret
              that follows: the two wrap together (extra/fidelity/video/long-content). */}
          {titleUrl ? (
            <Link href={titleUrl} target="_blank" rel="noreferrer">
              <Text text={title} lineBreaks={false} />
            </Link>
          ) : (
            <Text text={title} lineBreaks={false} />
          )}
          <span className="sbk-video__trigger" aria-hidden="true">
            {" "}
            <span className="sbk-video__expand">
              <MediaCaret size={16} />
            </span>
          </span>
        </div>
      )}
      <Link
        className="sbk-video__frame"
        href={typeof json.video_url === "string" ? (json.video_url as string) : titleUrl}
        target="_blank"
        rel="noreferrer"
        aria-label={altText}
      >
        {thumbnailUrl && <img className="sbk-video__thumb" src={thumbnailUrl} alt="" />}
        <span className="sbk-video__overlay">
          <span className="sbk-video__play">
            <PlayIcon />
            <span className="sbk-video__play-label">Video</span>
          </span>
        </span>
      </Link>
    </div>
  );
}

/**
 * The expand caret after an image's or a video's title, a 20-unit glyph that Slack draws at 16px
 * in a 24px icon button. Our own drawing, tuned against Slack's pixels: a triangle filled and
 * stroked in the text color, so the stroke's round joins round its corners. It points down, or
 * right for a hidden image, the down triangle turned a quarter about the box's center.
 */
const CARET_PATHS = {
  down: "M6.4 8.13H13.6L10 12.18Z",
  right: "M8.13 6.4L12.18 10L8.13 13.6Z",
};

export function MediaCaret({
  direction = "down",
  className,
  size,
}: {
  direction?: "down" | "right";
  className?: string;
  /** Width and height in pixels, for a caret that its CSS doesn't size. */
  size?: number;
}) {
  return (
    <svg className={className} viewBox="0 0 20 20" width={size} height={size} aria-hidden="true">
      <path
        d={CARET_PATHS[direction]}
        fill="currentColor"
        stroke="currentColor"
        strokeWidth={1.78}
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Inline SVG icons. Where Slack draws an icon with its "Slack v2" icon font, we don't ship that
 * font or copy its outlines: the icon is our own drawing, built from simple shapes and tuned by
 * comparing its pixels with the reference snapshots.
 */
import { type SVGProps, useId } from "react";

/**
 * A chevron: one stroke through three points, the same on both sides. Its numbers were fitted to the
 * pixels of Slack's arrow, starting from random ones: `tools/visual/src/iconFit` has the script and
 * what it found.
 */
export function ChevronDownIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" width="20" height="20" fill="none" aria-hidden="true" {...props}>
      <path
        d="M6.23 7.96L10 11.71L13.77 7.96"
        stroke="currentColor"
        strokeWidth="1.47"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * A calendar page: a rounded frame with a header bar and a grid of eight day dots. Our own drawing,
 * for an icon button, and for the date field when our font (elements/IconFonts.css) isn't there.
 */
export function CalendarIcon(props: SVGProps<SVGSVGElement>) {
  const dots = [
    [7.5, 6.89],
    [10.5, 6.89],
    [4.5, 9.2],
    [7.5, 9.2],
    [10.5, 9.2],
    [4.5, 11.35],
    [7.5, 11.35],
    [10.5, 11.35],
  ];
  return (
    <svg viewBox="0 0 15 15" width="20" height="20" fill="none" aria-hidden="true" {...props}>
      <rect
        x="1.32"
        y="1.43"
        width="12.36"
        height="12.3"
        rx="1.32"
        stroke="currentColor"
        strokeWidth="1.11"
      />
      <rect x="1.32" y="3.81" width="12.36" height="1.11" fill="currentColor" />
      {dots.map(([cx, cy]) => (
        <circle key={`${cx},${cy}`} cx={cx} cy={cy} r="0.72" fill="currentColor" />
      ))}
    </svg>
  );
}

/**
 * A clock: a ring with an L-shaped hand pointing at three o'clock. Our own drawing, fitted to Slack's
 * pixels (`tools/visual/src/iconFit`), as is how far a field moves it down.
 */
export function ClockIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" width="20" height="20" fill="none" aria-hidden="true" {...props}>
      <circle cx="9.97" cy="10" r="8.3" stroke="currentColor" strokeWidth="1.57" />
      <path
        d="M9.74 5.76V10.27H13.75"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.53"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** A magnifying glass, in a select's list. Here since the first version (956df4b2); origin not known. */
export function SearchIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" width="16" height="16" fill="none" aria-hidden="true" {...props}>
      <circle cx="8.5" cy="8.5" r="5" stroke="currentColor" strokeWidth="1.5" />
      <path d="M12.5 12.5L16 16" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}
/**
 * A trash can: a handle, a lid and a body with two slats. Our own drawing, fitted to Slack's pixels
 * (`tools/visual/src/iconFit`), as is the one in a card (`slackIcons.tsx`), which has numbers of its own.
 */
export function TrashIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" width="16" height="16" fill="none" aria-hidden="true" {...props}>
      <g stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M7.25 4.27V3.26A1.5 1.5 0 0 1 8.75 1.76H11.25A1.5 1.5 0 0 1 12.75 3.26V4.27M2.75 7.29V5.77A1.5 1.5 0 0 1 4.25 4.27H15.75A1.5 1.5 0 0 1 17.25 5.77V7.29ZM4.25 7.29V16.29A1.5 1.5 0 0 0 5.75 17.79H14.25A1.5 1.5 0 0 0 15.75 16.29V7.29M8.25 10.31V14.76M11.75 10.31V14.76" />
      </g>
    </svg>
  );
}
/**
 * A hand giving a thumbs-up: a cuff and a hand with the thumb raised, drawn as outlines. Our own
 * drawing, tuned against Slack's feedback buttons; the thumbs-down is the same drawing flipped.
 */
const THUMB = (
  <g stroke="currentColor" strokeWidth="1.51" strokeLinejoin="round">
    <path d="M6.02 7.34H1.73V15.43A1.78 1.78 0 0 0 3.51 17.21H6.02Z" />
    <path d="M6.02 7.34H6.63L10.24 2.28A1.51 1.51 0 0 1 12.91 3.6L11.55 8.07L15.02 7.61Q17.6 7.27 17.34 10.05Q16.69 17.21 13.06 17.21H6.02" />
  </g>
);

/** The picked thumbs-up: the cuff and hand filled, a gap apart. Mirrored for the thumbs-down. */
const THUMB_FILLED = (
  <g fill="currentColor" stroke="currentColor" strokeWidth="1.12" strokeLinejoin="round">
    <path d="M5.15 7.66H2.05V16.19A1.64 1.64 0 0 0 3.69 17.83H5.15Z" />
    <path d="M7.54 7.84L10.53 2.82A1.69 1.69 0 0 1 13.57 4.26L12.24 7.99L15.83 7.86Q18.21 7.77 18.06 10.09Q17.56 17.83 12.54 17.83H7.54Z" />
  </g>
);

/**
 * Turns a thumbs-up upside down where Slack's thumbs-down sits: the outlined one half a unit right
 * and 0.4 up from its mirror image, the picked one right on it.
 */
const THUMB_DOWN = "matrix(1 0 0 -1 0.5 19.6)";
const THUMB_DOWN_FILLED = "matrix(1 0 0 -1 0 20)";

export function ThumbsUpIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" width="16" height="16" fill="none" aria-hidden="true" {...props}>
      {THUMB}
    </svg>
  );
}
export function ThumbsDownIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" width="16" height="16" fill="none" aria-hidden="true" {...props}>
      <g transform={THUMB_DOWN}>{THUMB}</g>
    </svg>
  );
}
/** The thumbs-up on a picked feedback button. */
export function ThumbsUpFilledIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" width="16" height="16" fill="none" aria-hidden="true" {...props}>
      {THUMB_FILLED}
    </svg>
  );
}
/** The thumbs-down on a picked feedback button. */
export function ThumbsDownFilledIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" width="16" height="16" fill="none" aria-hidden="true" {...props}>
      <g transform={THUMB_DOWN_FILLED}>{THUMB_FILLED}</g>
    </svg>
  );
}

/** Three dots in a row. Our own drawing, the dots 3.5 units wide and 2 from the edges as Slack's. */
export function KebabIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 20 20"
      width="13"
      height="13"
      fill="currentColor"
      aria-hidden="true"
      {...props}
    >
      <circle cx="3.75" cy="10" r="1.75" />
      <circle cx="10" cy="10" r="1.75" />
      <circle cx="16.25" cy="10" r="1.75" />
    </svg>
  );
}
/**
 * A page with a folded corner and an up arrow at its foot, used by file_input. Our own drawing,
 * tuned against Slack's.
 */
export function FileUploadIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" width="16" height="16" fill="none" aria-hidden="true" {...props}>
      <g stroke="currentColor" strokeWidth="1.45" strokeLinejoin="round" strokeLinecap="round">
        <path d="M3.15 10.35V4.86A2.42 2.42 0 0 1 5.57 2.44H13.71L16.73 6.06V15.14A2.42 2.42 0 0 1 14.31 17.56H9.59" />
        <path d="M11.74 4.8V6.15A1.15 1.15 0 0 0 12.89 7.3H14.28" />
        <path d="M5.15 17.7V12.85M2.79 15.21L5.15 12.85L7.51 15.21" />
      </g>
    </svg>
  );
}

/** An arrow leaving a box, for an icon button. Here since the first version (956df4b2); origin not known. */
export function ExternalLinkIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" width="13" height="13" fill="none" aria-hidden="true" {...props}>
      <path
        d="M8 5H5.5C4.7 5 4 5.7 4 6.5V14.5C4 15.3 4.7 16 5.5 16H13.5C14.3 16 15 15.3 15 14.5V12"
        stroke="currentColor"
        strokeWidth="1.3"
      />
      <path
        d="M11 4H16V9M16 4L9 11"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * A padlock: a rounded body and a shackle. Our own drawing, tuned against Slack's private channel
 * and canvas padlocks.
 */
/** The padlock LockIcon, LockFilledIcon and Select's private channels draw. Internal, not exported by the package. */
export const PADLOCK = (
  <g stroke="currentColor" strokeWidth="1.47">
    <rect x="3.76" y="8.24" width="12.48" height="9.08" rx="0.99" />
    <path d="M6.29 8.24V6.03A3.71 3.71 0 0 1 13.71 6.03V8.24" />
  </g>
);

export function LockIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" width="13" height="13" fill="none" aria-hidden="true" {...props}>
      {PADLOCK}
    </svg>
  );
}

/** The "#" ChannelHashIcon and Select's channels draw. Internal, not exported by the package. */
export const CHANNEL_HASH = (
  <g stroke="currentColor">
    <path d="M9.04 2L6.38 18.01M13.82 2L11.16 18.01" strokeWidth="1.46" />
    <path d="M3.27 6.7H17.88M2.25 13.72H16.86" strokeWidth="1.45" />
  </g>
);

/** A channel's "#": two slanted bars and two rules. Our own drawing, tuned against Slack's. */
export function ChannelHashIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" width="18" height="18" fill="none" aria-hidden="true" {...props}>
      {CHANNEL_HASH}
    </svg>
  );
}
/** A close cross: two round-ended strokes. Our own drawing, at the size of Slack's. */
export function CloseIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" width="18" height="18" fill="none" aria-hidden="true" {...props}>
      <path
        d="M4 4L16 16M16 4L4 16"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * An envelope: a rounded frame with a flap. Our own drawing, with lines that stay over 1px at 13px (a
 * message's field), as a browser paints a thinner one too light. `TextInput.css` corrects its height
 * and place, there and at 15px (a modal's field). A field shows it on a page without the envelope's
 * font (`FontIcon.tsx`).
 */
export function EmailIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 15 15" width="15" height="15" fill="none" aria-hidden="true" {...props}>
      <rect
        x="0.775"
        y="1.705"
        width="12.4"
        height="9.625"
        rx="1.95"
        stroke="currentColor"
        strokeWidth="1.2"
      />
      <path
        d="M3.44 4.54L7 7.3L10.575 4.54"
        stroke="currentColor"
        strokeWidth="1.17"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * A chain link: two open links hooked into each other on a diagonal, the second the first turned
 * half around. Our own drawing at the size of Slack's: 16 of its 20 units both ways, with a 1.5
 * stroke, round ends and bends of radius 3.25. `TextInput.css` makes the stroke 1.55 at 13px (a
 * message's field). A field shows it on a page without the link's font (`FontIcon.tsx`).
 */
export function LinkGlyphIcon(props: SVGProps<SVGSVGElement>) {
  const link = "M10.6 4.8L11.7 3.7A3.25 3.25 0 0 1 16.3 8.3L12.97 11.63A3.25 3.25 0 0 1 8.05 11.15";
  return (
    <svg viewBox="0 0 20 20" width="15" height="15" fill="none" aria-hidden="true" {...props}>
      <g stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
        <path d={link} />
        <path d={link} transform="rotate(180 10 10)" />
      </g>
    </svg>
  );
}

/**
 * An arrow that comes down and points left, beside "Press 'enter' to submit". Our own drawing, tuned
 * against Slack's.
 */
export function ReturnIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" width="13" height="13" fill="none" aria-hidden="true" {...props}>
      <path
        d="M18.25 3.9V11.9H2.05M5.95 7.65L2.05 11.9L5.95 16.15"
        stroke="currentColor"
        strokeWidth="1.57"
      />
    </svg>
  );
}

/** Two boxes and a circle, joined, for an icon button. Here since the first version (956df4b2); origin not known. */
export function WorkflowIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" width="14" height="14" fill="none" aria-hidden="true" {...props}>
      <rect x="2.5" y="8.5" width="4" height="4" rx="1" stroke="currentColor" strokeWidth="1.3" />
      <rect x="13.5" y="8.5" width="4" height="4" rx="1" stroke="currentColor" strokeWidth="1.3" />
      <path
        d="M6.5 10.5H8.5C9.6 10.5 10.4 9.7 10.4 8.6V5.5"
        stroke="currentColor"
        strokeWidth="1.3"
      />
      <path
        d="M6.5 10.5H8.5C9.6 10.5 10.4 11.3 10.4 12.4V15.5"
        stroke="currentColor"
        strokeWidth="1.3"
      />
      <circle cx="10.5" cy="3.5" r="1.7" stroke="currentColor" strokeWidth="1.3" />
    </svg>
  );
}
/**
 * A down arrow above a line: a table's "Download table" action (18px), a data table's menu item
 * (16px) and a chart's "Download chart data" menu item (15px). Our own drawing, fitted to Slack's
 * pixels at these sizes (`tools/visual/src/iconFit`).
 */
export function DownloadIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" {...props}>
      <path
        d="M10 4V13.03M6 8.98L10 13.03L14 8.98M5.99 16.01H14.01"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.49"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
/**
 * Two stacked rounded squares: the front one whole, the back one showing its left and bottom
 * edges. Our own drawing, fitted to Slack's pixels (`tools/visual/src/iconFit`). A card's `copy` and
 * `clipboard` icons are the same one.
 */
export const COPY_SHEETS = (
  <g stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">
    <rect x="6.25" y="2.26" width="11.5" height="11.5" rx="1.5" />
    <path d="M4 6.16A1.75 1.75 0 0 0 2.25 7.91V16.3A1.46 1.46 0 0 0 3.71 17.76H12.1A1.75 1.75 0 0 0 13.85 16.01" />
  </g>
);
export function CopyIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" width="18" height="18" fill="none" aria-hidden="true" {...props}>
      {COPY_SHEETS}
    </svg>
  );
}
/**
 * Two interlocking chain links on a diagonal, as the link hover card's heading and a rich text
 * link draw them. Our own drawing, one link turned half a turn being the other: a straight end, a half
 * circle, a longer straight side and a hook that leaves it smoothly. The lengths and radii were fitted
 * to the pixels of Slack's at 12, 15 and 16px. The hover card's 16px has a slightly thinner line
 * (`HoverCard.tsx`) and a citation's 12px a thicker one (`RichText.css`).
 */
export function LinkIcon(props: SVGProps<SVGSVGElement>) {
  const link = "M13.47 6.41H16.01a3.59 3.59 0 0 1 0 7.18H11.34A3.32 3.32 0 0 1 8.06 9.75";
  return (
    <svg
      viewBox="0 0 20 20"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.46"
      strokeLinecap="round"
      aria-hidden="true"
      {...props}
    >
      <path d={link} transform="rotate(-45 10 10)" />
      <path d={link} transform="rotate(135 10 10)" />
    </svg>
  );
}

/**
 * A task's checkbox in a Markdown list: a rounded frame, or a filled one with a check left out of it.
 * Our own drawing: the filled box and the stroke through three points are fitted to Slack's pixels
 * (`tools/visual/src/iconFit`).
 */
export function CheckboxIcon({ checked }: { checked: boolean }) {
  const check = useId();
  return (
    <svg
      className="sbk-rich-list__checkbox"
      viewBox="0 0 20 20"
      width="16"
      height="16"
      role="img"
      aria-label={checked ? "Done" : "To do"}
    >
      {checked ? (
        <>
          <mask id={check}>
            <rect width="20" height="20" fill="white" />
            <path
              d="M6.74 9.98L8.74 12.76L13.27 7.23"
              fill="none"
              stroke="black"
              strokeWidth="1.48"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </mask>
          <rect
            x="1.51"
            y="1.51"
            width="16.98"
            height="16.98"
            rx="2.99"
            fill="currentColor"
            mask={`url(#${check})`}
          />
        </>
      ) : (
        <rect
          x="2.25"
          y="2.25"
          width="15.5"
          height="15.5"
          rx="3"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
        />
      )}
    </svg>
  );
}

/**
 * "Open in new tab": an open-cornered box with an arrow leaving it. Our own drawing, fitted to Slack's
 * pixels (`tools/visual/src/iconFit`).
 */
export function NewWindowIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" width="20" height="20" fill="none" aria-hidden="true" {...props}>
      <g stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M8.25 4.76H5.75A3 3 0 0 0 2.75 7.76V14.26A3 3 0 0 0 5.75 17.26H12.25A3 3 0 0 0 15.25 14.26V11.76" />
        <path d="M12.75 2.76H17.25V7.26M17.25 2.76L8.74 11.27" />
      </g>
    </svg>
  );
}
/**
 * The image action group's "open in window": a window with an arrow inside, in front of a
 * hatched one. Our own drawing, tuned against Slack's.
 */
export function OpenInWindowIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" width="20" height="20" fill="none" aria-hidden="true" {...props}>
      <g stroke="currentColor" strokeLinejoin="round">
        <rect x="6.22" y="1.7" width="12.03" height="12.05" rx="2.4" strokeWidth="1.5" />
        <path
          d="M6.22 6.28H3.76A2 2 0 0 0 1.76 8.28V16.13A2 2 0 0 0 3.76 18.13H11.75A2 2 0 0 0 13.75 16.13V13.75"
          strokeWidth="1.5"
        />
        <path
          d="M10.57 5.17H14.85V9.5M14.85 5.17L9.67 10.29"
          strokeWidth="1.47"
          strokeLinecap="round"
        />
        <path
          d="M1.76 12.24L6.22 7.78M4.25 13.75L6.22 11.78M1.76 16.24L4.25 13.75M3.88 18.13L8.25 13.75M7.88 18.13L12.25 13.75M11.88 18.13L13.75 16.25"
          strokeWidth="1.06"
        />
      </g>
    </svg>
  );
}
/**
 * "More actions": three dots in a column. Our own drawing, the dots 3.5 units wide and 2 from the
 * edges as Slack's.
 */
export function EllipsisVerticalIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" {...props}>
      <g fill="currentColor">
        <circle cx="10" cy="3.75" r="1.75" />
        <circle cx="10" cy="10" r="1.75" />
        <circle cx="10" cy="16.25" r="1.75" />
      </g>
    </svg>
  );
}
/**
 * A chart's "View as table": a rounded frame with two rules. Our own drawing, tuned against
 * Slack's; the top edge is a touch thinner than the rest, as Slack's is.
 */
export function TableIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" width="15" height="15" fill="none" aria-hidden="true" {...props}>
      <g stroke="currentColor">
        <path
          d="M2.27 5.32V15.01A1.84 1.84 0 0 0 4.11 16.85H15.89A1.84 1.84 0 0 0 17.73 15.01V5.32"
          strokeWidth="1.46"
        />
        <path
          d="M2.27 5.32A1.84 1.84 0 0 1 4.11 3.47H15.89A1.84 1.84 0 0 1 17.73 5.32"
          strokeWidth="1.35"
        />
        <path d="M2.27 7.85H17.73M2.27 12.25H17.73" strokeWidth="1.49" />
      </g>
    </svg>
  );
}
/** A chart's "Copy as image": a framed picture of a sun over hills. Our own drawing, tuned against Slack's. */
export function ImageIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" width="15" height="15" fill="none" aria-hidden="true" {...props}>
      <g stroke="currentColor" strokeLinejoin="round">
        <rect x="2.1" y="3.04" width="15.79" height="14.16" rx="0.39" strokeWidth="1.34" />
        <circle cx="8" cy="7.2" r="1.7" strokeWidth="1.48" />
        <path d="M2.1 13.38L5.68 10.96L8.35 14.31L12.51 9.7L17.9 12.64" strokeWidth="1.43" />
      </g>
    </svg>
  );
}
/** A speech bubble with a square bottom-right corner, on a message mention it can't show. Our own drawing, tuned against Slack's. */
export function MessageIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" width="15" height="15" fill="none" aria-hidden="true" {...props}>
      <path
        d="M17.55 9.89A7.68 7.68 0 1 0 9.87 17.57H17.17A0.38 0.38 0 0 0 17.55 17.19Z"
        stroke="currentColor"
        strokeWidth="1.48"
        strokeLinejoin="round"
      />
    </svg>
  );
}
/**
 * The padlock on a canvas or list it can't show. Slack draws the same outlined padlock as for a
 * private channel, so this is `LockIcon`'s drawing at 15px.
 */
export function LockFilledIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" width="15" height="15" fill="none" aria-hidden="true" {...props}>
      {PADLOCK}
    </svg>
  );
}
/** A closed eye: a lid with five lashes, on a file it can't show. Our own drawing, tuned against Slack's. */
export function EyeClosedIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" width="15" height="15" fill="none" aria-hidden="true" {...props}>
      <g stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        <path d="M2.74 8.73Q10 17.35 17.26 8.73" />
        <path
          d="M10 13.91V15.36M6.72 13.28L6.4 14.42M13.28 13.28L13.6 14.42M4.31 11.44L3.31 12.82M15.69 11.44L16.69 12.82"
          strokeWidth="1.52"
        />
      </g>
    </svg>
  );
}
/**
 * A warning sign before "user not found": a triangle with round corners around an exclamation mark. Our
 * own drawing, a circle at each corner joined by the straight lines that touch them, fitted to Slack's
 * pixels (`tools/visual/src/iconFit`).
 */
export function WarningIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" width="15" height="15" fill="none" aria-hidden="true" {...props}>
      <g stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
        <path d="M8.382 3.8826A1.88 1.88 0 0 1 11.618 3.8826L17.748 14.2426A1.88 1.88 0 0 1 16.13 17.08H3.87A1.88 1.88 0 0 1 2.252 14.2426Z" />
        <path d="M10 7.53V11" />
      </g>
      <circle cx="10" cy="13.81" r="1" fill="currentColor" />
    </svg>
  );
}
/**
 * A plug on the diagonal, on the button that disconnects an account: two prongs, a round-backed body
 * and a cord. Our own drawing, fitted to Slack's pixels (`tools/visual/src/iconFit`).
 */
export function PlugIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" width="15" height="15" fill="none" aria-hidden="true" {...props}>
      <g stroke="currentColor" strokeWidth="1.46" strokeLinecap="round" strokeLinejoin="round">
        <path
          d="M-1.03 -7.79V-3.94M3.19 -7.79V-3.94M-3.18 -3.94H5.34V-0.81A4.26 3.91 0 0 1 -3.18 -0.81ZM1.08 3.1V7.55A1.98 1.98 0 0 1 -1.633 9.3893"
          transform="translate(10 10) rotate(45)"
        />
      </g>
    </svg>
  );
}

import { Fragment, type ReactNode, useRef, useState } from "react";
import { useClientLayoutEffect } from "../useClientLayoutEffect";

/**
 * The formatting toolbar's glyphs, grouped as the separators split them. Our own drawings, tuned
 * against Slack's pixels: round-capped strokes in the text color in a 20-unit box, drawn at 18px,
 * with filled dots for the list bullets.
 */
const FORMATTING_GROUPS: { label: string; glyph: ReactNode }[][] = [
  [
    {
      label: "Bold",
      glyph: (
        <path
          d="M5.22 2.83H10A3.59 3.59 0 0 1 10 10H5.22ZM5.22 10H11.57A3.48 3.48 0 0 1 11.57 16.96H5.22Z"
          strokeWidth={2.4}
        />
      ),
    },
    {
      label: "Italic",
      glyph: <path d="M7.88 2.77H15.06M4.9 17.2H12.07M11.47 2.77L8.55 17.2" strokeWidth={1.9} />,
    },
    {
      label: "Underline",
      glyph: (
        <path
          d="M5.56 2.39V10.46A4.44 4.44 0 0 0 14.44 10.46V2.39M2.85 17.92H17.15"
          strokeWidth={1.5}
        />
      ),
    },
    {
      label: "Strikethrough",
      glyph: (
        <path
          d="M13.3 4.23A3.92 3.94 0 0 0 6.7 9.42M13.94 12.97A4.4 2.93 0 1 1 5.71 14.96M2.76 10.3H17.24"
          strokeWidth={1.5}
        />
      ),
    },
  ],
  [
    {
      label: "Link",
      glyph: (
        <g strokeWidth={1.45}>
          <g transform="rotate(-44.97 13.36 6.66)">
            <path d="M12.09 3.05A3.18 3.18 0 0 1 13.33 3.18H14.73A3.48 3.48 0 0 1 14.73 10.14H8.52A7.34 7.34 0 0 1 6.46 6.54" />
          </g>
          <g transform="rotate(180 10 10) rotate(-44.97 13.36 6.66)">
            <path d="M12.09 3.05A3.18 3.18 0 0 1 13.33 3.18H14.73A3.48 3.48 0 0 1 14.73 10.14H8.52A7.34 7.34 0 0 1 6.46 6.54" />
          </g>
        </g>
      ),
    },
    {
      label: "Ordered list",
      glyph: (
        <g strokeWidth={1.45}>
          <path d="M7.83 4.3H17.73M7.83 10.8H17.73M7.83 17.21H17.73" />
          <path
            strokeWidth={1.14}
            d="M2.08 2.81L3.58 2.78V6.48M2.26 6.48H4.65M2.07 13.92A1.34 1.34 0 1 1 4.26 15.28L2.07 17.65H4.88"
          />
        </g>
      ),
    },
    {
      label: "Bulleted list",
      glyph: (
        <g strokeWidth={1.5}>
          <path d="M7.75 3H17.75M7.75 10H17.75M7.75 17H17.75" />
          <g fill="currentColor" stroke="none">
            <circle cx="3" cy="3" r="1" />
            <circle cx="3" cy="10" r="1" />
            <circle cx="3" cy="17" r="1" />
          </g>
        </g>
      ),
    },
  ],
  [
    {
      label: "Blockquote",
      glyph: (
        <path
          d="M2.75 2.88V17.2M6.75 3.8H15.25M6.75 10.3H17.24M6.75 16.25H14.2"
          strokeWidth={1.5}
        />
      ),
    },
    {
      label: "Code",
      glyph: (
        <path
          d="M4.89 6.84L1.7 10L4.89 13.16M15.11 6.84L18.3 10L15.11 13.16M11.78 3.83L8.21 16.17"
          strokeWidth={1.43}
        />
      ),
    },
    {
      label: "Code block",
      glyph: (
        <path
          d="M3.45 4.05L1.54 6.23L3.45 8.5M11 4.05L13.02 6.23L11 8.5M8.57 2.29L6.1 10.07M15.3 3.7H18.21V17.2H3.29V12.75"
          strokeWidth={1.44}
        />
      ),
    },
  ],
];

const MORE_GLYPH = (
  <g fill="currentColor" stroke="none">
    <circle cx="3.75" cy="10" r="1.75" />
    <circle cx="10" cy="10" r="1.75" />
    <circle cx="16.25" cy="10" r="1.75" />
  </g>
);

/** The sizes in RichTextInput.css: a button with its 2px margins, a separator with its 4px ones, the
 * margin the first and last button go without, and the bar's padding on both sides. */
const TOOL = 32;
const SEPARATOR = 9;
const EDGE_MARGIN = 2;
const BAR_PADDING = 8;

/** How many of the formatting buttons a bar this wide has room for, keeping room for "More options"
 * unless all of them fit. */
function toolsThatFit(barWidth: number): number {
  const room = barWidth - BAR_PADDING + 2 * EDGE_MARGIN;
  // Where each button ends.
  let end = 0;
  const ends = FORMATTING_GROUPS.flatMap((group, i) => {
    if (i > 0) end += SEPARATOR;
    return group.map(() => (end += TOOL));
  });
  if (end <= room) return ends.length;
  return ends.filter((x) => x + TOOL <= room).length;
}

/** The formatting bar Slack shows above a modal's rich-text editor. Its buttons can't format text
 * yet, so they're marked unavailable, but they show the formats at the caret as pressed; they dim
 * until the editor has focus, as Slack's do. In a narrow field, a "More options" button takes the
 * place of those that don't fit (fixtures/extra/modal/actions-rich-text). */
export function RichTextToolbar({ pressed }: { pressed: ReadonlySet<string> }) {
  const ref = useRef<HTMLDivElement>(null);
  const [fitting, setFitting] = useState(Number.POSITIVE_INFINITY);
  useClientLayoutEffect(() => {
    const bar = ref.current;
    if (!bar || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      // A bar that isn't drawn has no width, which says nothing about the room it will have.
      if (bar.clientWidth > 0) setFitting(toolsThatFit(bar.clientWidth));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(bar);
    return () => observer.disconnect();
  }, []);

  let before = 0;
  const groups = FORMATTING_GROUPS.map((group) => {
    const shown = group.slice(0, Math.max(0, fitting - before));
    before += group.length;
    return shown;
  }).filter((group) => group.length > 0);
  return (
    <div
      ref={ref}
      className="sbk-rich-text-input__toolbar"
      role="toolbar"
      aria-orientation="horizontal"
      aria-label="Formatting"
    >
      {groups.map((group, i) => (
        <Fragment key={group[0]?.label}>
          {i > 0 && <span className="sbk-rich-text-input__separator" />}
          {group.map((icon) => (
            <Tool key={icon.label} label={icon.label} pressed={pressed.has(icon.label)}>
              {icon.glyph}
            </Tool>
          ))}
        </Fragment>
      ))}
      {fitting < before && <Tool label="More options">{MORE_GLYPH}</Tool>}
    </div>
  );
}

function Tool({
  label,
  pressed = false,
  children,
}: {
  label: string;
  pressed?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className="sbk-rich-text-input__tool"
      aria-label={label}
      aria-disabled="true"
      aria-pressed={pressed}
      tabIndex={-1}
    >
      <Glyph>{children}</Glyph>
    </button>
  );
}

/** The composer row's "Aa" (show formatting) and emoji glyphs, drawn like the toolbar's. */
const FORMATTING_GLYPH = (
  <g strokeWidth={1.53}>
    <path d="M0.71 17.06L5.5 2.04L10.54 17.06M2.54 13.05H8.84M12.65 9.64A2.47 2.17 0 0 1 19.33 10.66V17.06" />
    <path
      strokeWidth={1.49}
      d="M19.33 11.96H15.38C11.78 11.96 11.78 16.98 15.03 16.98Q18.11 16.98 19.04 14.82"
    />
  </g>
);
const EMOJI_GLYPH = (
  <g strokeWidth={1.5}>
    <circle cx="10" cy="10" r="8.25" />
    <path d="M6.68 12.15Q10 16.53 13.32 12.15" />
    <g fill="currentColor" stroke="none">
      <circle cx="7.57" cy="7.96" r="1.36" />
      <circle cx="12.43" cy="7.96" r="1.36" />
    </g>
  </g>
);

/** A 20-unit glyph at 18px: its strokes round-capped in the text color, unfilled unless a shape
 * fills itself. */
function Glyph({ children }: { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 20 20"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

/** The row Slack draws under the editor: "Aa" shows or hides the formatting bar (underlined while
 * it's shown), and an emoji button, unavailable until block-kit has an emoji picker. */
export function RichTextComposerActions({
  formatting,
  divided = false,
  onToggleFormatting,
}: {
  formatting: boolean;
  /** Draws the hairline Slack shows above the footer while text runs past the editor. */
  divided?: boolean;
  onToggleFormatting: () => void;
}) {
  return (
    <div
      className={
        divided
          ? "sbk-rich-text-input__footer sbk-rich-text-input__footer--divided"
          : "sbk-rich-text-input__footer"
      }
      role="toolbar"
      aria-orientation="horizontal"
      aria-label="Composer actions"
    >
      <button
        type="button"
        className="sbk-rich-text-input__action sbk-rich-text-input__action--formatting"
        aria-label="Show formatting"
        aria-pressed={formatting}
        onClick={onToggleFormatting}
      >
        <Glyph>{FORMATTING_GLYPH}</Glyph>
      </button>
      <button
        type="button"
        className="sbk-rich-text-input__action"
        aria-label="Emoji"
        aria-disabled="true"
        tabIndex={-1}
      >
        <Glyph>{EMOJI_GLYPH}</Glyph>
      </button>
    </div>
  );
}

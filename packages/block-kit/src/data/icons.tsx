import type { CSSProperties, ReactNode } from "react";
import { inlineStyle } from "../inlineStyle";

/**
 * Small inline icons shared by the table, plan and carousel blocks. Each is our own drawing, built
 * from strokes and dots and tuned by comparing its pixels with Slack's glyphs in the reference
 * snapshots (`catalog/table`, `catalog/agents`, `catalog/card-and-carousel`). None copies Slack's
 * paths. The sort arrows and the expand icons have their numbers from
 * `tools/visual/src/iconFit`.
 */

/** A magnifying glass, on a data table's Search button. */
export function SearchIcon() {
  return (
    <StrokeGlyph size={20} width={1.51}>
      <circle cx="8.99" cy="8.99" r="6.76" />
      <path d="M14.03 14.03L17.76 17.76" />
    </StrokeGlyph>
  );
}

/**
 * The smaller, heavier magnifying glass inside a data table's filter box: Slack's `search-small`. The
 * filter shows this one on a page without the glass's font (`FontIcon.tsx`).
 */
export function SearchSmallIcon() {
  return (
    <StrokeGlyph size={20}>
      <circle cx="9.73" cy="10.71" r="3.48" />
      <path d="M12.23 13.24L14 15.03" />
    </StrokeGlyph>
  );
}

/**
 * Two arrows pointing out to opposite corners: Slack's `expand-diagonal`, on a data table cell's
 * expand button and, at 13px, on a long table's "Open full table". One arrow, turned for the other. Its
 * shaft starts a little inside, under the line of the head: where all three lines meet in one point,
 * Chromium paints a pixel between them too dark.
 */
export function ExpandDiagonalIcon({ size = 20 }: { size?: number }) {
  return (
    <StrokeGlyph size={size}>
      {[0, 180].map((turn) => (
        <path
          key={turn}
          d="M13.25 2.24H17.76V6.75M16.47 3.53L11.75 8.25"
          transform={`rotate(${turn} 10 10)`}
        />
      ))}
    </StrokeGlyph>
  );
}

/**
 * Four arrows pointing out to the corners, on a data table's expand button: one arrow, turned. Its
 * shaft starts inside, as the diagonal one's does.
 */
export function ExpandIcon() {
  return (
    <StrokeGlyph size={20}>
      {[0, 90, 180, 270].map((turn) => (
        <path
          key={turn}
          d="M12.75 2.24H17.76V7.25M16.47 3.53L12.27 7.73"
          transform={`rotate(${turn} 10 10)`}
        />
      ))}
    </StrokeGlyph>
  );
}

/** Three dots in a column, on a data table's More actions button. */
export function KebabIcon() {
  return (
    <svg viewBox="0 0 20 20" width="20" height="20" fill="currentColor" aria-hidden="true">
      <circle cx="10" cy="3.82" r="1.72" />
      <circle cx="10" cy="10" r="1.72" />
      <circle cx="10" cy="16.18" r="1.72" />
    </svg>
  );
}

/**
 * Where the caret's arms start and meet, along the way it points. The shape is the same in every
 * direction, but Slack doesn't set its carets as turns of one another: on the way it points, the
 * one down sits furthest back and the one left furthest forward (measured in their pixels).
 */
const CARETS = {
  right: { ends: 8.22, tip: 12, turn: undefined },
  down: { ends: 7.92, tip: 11.7, turn: "rotate(90deg)" },
  left: { ends: 8.48, tip: 12.26, turn: "rotate(180deg)" },
};

/** A caret drawn pointing right and turned from there (task card and plan toggles, carousel arrows). */
export function CaretIcon({
  direction = "right",
  size = 13,
}: {
  direction?: "right" | "down" | "left";
  size?: number;
}) {
  const { ends, tip, turn } = CARETS[direction];
  return (
    <StrokeGlyph size={size} width={1.54} style={turn ? { transform: turn } : undefined}>
      {/* Butt-capped arms with their own end dots: the dot radius is tuned apart from the
          stroke, so the arm ends land on Slack's pixels whether the caret is turned or not. */}
      <path d={`M${ends} 6.25L${tip} 10L${ends} 13.75`} strokeLinecap="butt" />
      <circle cx={ends} cy="6.25" r="0.73" fill="currentColor" stroke="none" />
      <circle cx={ends} cy="13.75" r="0.73" fill="currentColor" stroke="none" />
    </StrokeGlyph>
  );
}

const PAGE_CARETS = {
  left: { d: "M11.32 6.44L7.78 10L11.32 13.56", size: 20, width: 1.6 },
  right: { d: "M8.55 6.56L11.95 10L8.55 13.44", size: 18, width: 1.45 },
};

/** The carets on a data table's page buttons: Slack draws the previous page's larger than the next's. */
export function PageCaretIcon({ direction }: { direction: "left" | "right" }) {
  const { d, size, width } = PAGE_CARETS[direction];
  return (
    <StrokeGlyph size={size} width={width}>
      <path d={d} />
    </StrokeGlyph>
  );
}

/**
 * A chevron pointing down: on a sortable column header while it's hovered or focused, and at 15px on
 * a collapsible container.
 */
export function SortCaretIcon({ size }: { size?: number }) {
  return (
    <StrokeGlyph size={size} width={1.54}>
      <path d="M6.3 8.05L10 11.67L13.7 8.05" />
    </StrokeGlyph>
  );
}

/** An arrow pointing up, on the sort menu's Ascending item. */
export function ArrowUpIcon() {
  return (
    <StrokeGlyph>
      <path d="M10 16.24V3.76M4.75 9.26L10 3.76L15.25 9.26" />
    </StrokeGlyph>
  );
}

/** An arrow pointing down, on the sort menu's Descending item. */
export function ArrowDownIcon() {
  return (
    <StrokeGlyph width={1.49}>
      <path d="M10 3.77V16.26M4.74 10.73L10 16.26L15.26 10.73" />
    </StrokeGlyph>
  );
}

/** A check mark, beside the checked item of a menu. */
export function MenuCheckIcon() {
  return (
    <StrokeGlyph>
      <path d="M3.25 10.95L7.25 15.65L16.75 4.25" />
    </StrokeGlyph>
  );
}

/** A line drawing in a 20-unit box (16px unless sized), stroked 1.5 wide unless set, in the text color. */
function StrokeGlyph({
  children,
  size = 16,
  width = 1.5,
  style,
}: {
  children: ReactNode;
  size?: number;
  width?: number;
  style?: CSSProperties;
}) {
  return (
    <svg
      viewBox="0 0 20 20"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={width}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...inlineStyle(style)}
    >
      {children}
    </svg>
  );
}
